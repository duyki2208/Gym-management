/**
 * backend/controllers/checkInController.js
 * Quản lý Check-In và Nhận diện khuôn mặt theo Chi nhánh Độc lập (Multi-Branch)
 */
const faceClient = require("../utils/faceServiceClient");
const { evaluateAccess, loadPackages, presentMember } = require("../services/checkInAccessService");
const { resolvePermissions, PERMISSIONS } = require("../middleware/permissions");
const queueService = require("../utils/queueService");
const { literalSearch, pagination, QUERY_TIMEOUT_MS, queryError } = require("../utils/queryLimits");

// Cache embeddings theo từng chi nhánh: Map<branchCode, { data: [], fetchedAt: number }>
const embeddingCacheMap = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 phút

async function getEmbeddingCandidatesForBranch(models, branchCode) {
  const normalizedBranch = (branchCode || "HN01").toUpperCase();
  const cached = embeddingCacheMap.get(normalizedBranch);

  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS && cached.data.length > 0) {
    return cached.data;
  }

  const customers = await models.Customer.find(
    { faceEmbedding: { $exists: true, $not: { $size: 0 } } },
    "_id name code faceEmbedding packageType endDate activePackage"
  )
    .limit(2001).maxTimeMS(QUERY_TIMEOUT_MS)
    .populate({ path: "activePackage", select: "status", options: { maxTimeMS: QUERY_TIMEOUT_MS } })
    .lean();
  if (customers.length > 2000) {
    throw Object.assign(new Error("Cơ sở vượt giới hạn 2.000 hồ sơ khuôn mặt; cần phân vùng trước khi nhận diện"), { statusCode: 503, code: "FACE_CANDIDATE_LIMIT" });
  }

  const formattedCandidates = [];
  for (const c of customers) {
    let status = c.activePackage?.status || "active";
    formattedCandidates.push({
      member_id: c._id.toString(),
      embedding: c.faceEmbedding,
      _meta: {
        name: c.name,
        code: c.code,
        packageType: c.packageType,
        endDate: c.endDate,
        status: status,
      },
    });
  }

  embeddingCacheMap.set(normalizedBranch, {
    data: formattedCandidates,
    fetchedAt: Date.now(),
  });

  return formattedCandidates;
}

// Invalidate cache khi có cập nhật embedding mới
function invalidateEmbeddingCache(branchCode = null) {
  if (branchCode) {
    embeddingCacheMap.delete(branchCode.toUpperCase());
  } else {
    embeddingCacheMap.clear();
  }
}

// Lấy danh sách khách hàng dành riêng cho trang Check-in
const getCheckInList = async (req, res) => {
  try {
    const Customer = req.models.Customer;
    const search = literalSearch(req.query.search);
    const { page, limit, skip } = pagination(req.query);

    const query = {};
    if (search) {
      query.$or = [
        { name: { $regex: search, $options: "i" } },
        { phone: { $regex: search, $options: "i" } },
        { code: { $regex: search, $options: "i" } },
      ];
    }

    const customers = await Customer.find(query)
      .select("_id name code phone packageType startDate endDate avatar avatarUrl activePackage")
      .populate("activePackage", "status")
      .sort({ name: 1, _id: 1 })
      .skip(skip).limit(limit).maxTimeMS(QUERY_TIMEOUT_MS)
      .lean();

    const packages = await loadPackages(req.models, customers.map(customer => customer._id));
    const now = new Date();
    const members = customers.map(customer => presentMember(customer,
      evaluateAccess(packages.filter(pkg => String(pkg.customer) === String(customer._id)), now), now));
    const total = await Customer.countDocuments(query).maxTimeMS(QUERY_TIMEOUT_MS);

    res.json({
      success: true,
      data: {
        customers: members,
        total,
        totalPages: Math.ceil(total / limit),
        currentPage: parseInt(page),
      },
    });
  } catch (error) {
    console.error("Lỗi lấy danh sách check-in:", error);
    queryError(res, error, "Lỗi lấy danh sách khách hàng");
  }
};

// Lấy tất cả lịch sử check-in (có phân trang)
const getAll = async (req, res) => {
  try {
    const CheckIn = req.models.CheckIn;
    const { page, limit, skip } = pagination(req.query);
    const query = {};
    if (req.query.customerId !== undefined) {
      if (typeof req.query.customerId !== 'string' || !/^[a-f0-9]{24}$/i.test(req.query.customerId)) {
        return res.status(400).json({ success: false, message: 'Mã hội viên không hợp lệ.' });
      }
      query.customerId = req.query.customerId;
    }
    for (const [name, operator] of [['start', '$gte'], ['end', '$lte']]) {
      if (req.query[name] !== undefined) {
        const value = req.query[name];
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value) || !Number.isFinite(Date.parse(value))) {
          return res.status(400).json({ success: false, message: 'Khoảng ngày check-in không hợp lệ.' });
        }
        query.time = { ...query.time, [operator]: new Date(value) };
      }
    }
    if (query.time?.$gte && query.time?.$lte && query.time.$gte > query.time.$lte) {
      return res.status(400).json({ success: false, message: 'Ngày bắt đầu phải trước ngày kết thúc.' });
    }
    const checkins = await CheckIn.find(query)
      .sort({ time: -1, _id: -1 })
      .skip(skip).limit(limit).maxTimeMS(QUERY_TIMEOUT_MS)
      .lean();

    const total = await CheckIn.countDocuments(query).maxTimeMS(QUERY_TIMEOUT_MS);

    res.json({
      success: true,
      data: {
        checkins,
        total,
        totalPages: Math.ceil(total / limit),
        currentPage: parseInt(page),
      },
    });
  } catch (error) {
    console.error("Lỗi lấy lịch sử check-in:", error);
    queryError(res, error, "Lỗi lấy lịch sử check-in");
  }
};

// Tạo mới check-in thủ công
const create = async (req, res) => {
  try {
    const Customer = req.models.Customer;
    const CustomerPackage = req.models.CustomerPackage;
    const CheckIn = req.models.CheckIn;

    const { customerId } = req.body;
    if (!customerId) {
      return res.status(400).json({ success: false, message: "Thiếu customerId" });
    }

    let customer = await Customer.findById(customerId);
    if (!customer) {
      const pkg = await CustomerPackage.findById(customerId);
      if (pkg && pkg.customer) {
        customer = await Customer.findById(pkg.customer);
      }
    }

    if (!customer) {
      return res.status(404).json({ success: false, message: "Không tìm thấy khách hàng" });
    }

    const now = new Date();
    const access = evaluateAccess(await loadPackages(req.models, [customer._id]), now);
    if (access.reason === 'pt_confirmation_required' && req.body.ptId) {
      const permissions = await resolvePermissions(req);
      if (!permissions.includes('*') && !permissions.includes(PERMISSIONS.WORKOUT_DEDUCT)) {
        return res.status(403).json({ success: false, message: 'Bạn không có quyền xác nhận khách vào tập với PT.' });
      }
      const trainer = await req.models.User.findOne({ _id: req.body.ptId, role: { $in: ['pt', 'pm'] }, isActive: true })
        .select('fullName username role').lean();
      if (!trainer) return res.status(400).json({ success: false, message: 'PT không hợp lệ hoặc đã ngừng hoạt động.' });
      access.allowed = true;
      access.doorAction = 'open';
      access.reason = 'pt_confirmed';
      access.message = `Đã xác nhận vào tập 1:1 với ${trainer.fullName || trainer.username}. Check-in không trừ buổi PT.`;
      access.pt.trainer = trainer;
    }
    const member = presentMember(customer, access, now);
    if (!access.allowed) return res.json({ success: true, rejected: true, doorAction: 'deny', member, message: access.message });
    const checkin = new CheckIn({
      customerId: customer._id,
      customerName: customer.name,
      customerCode: customer.code,
      packageType: member.packageType,
      customerPackage: access.selected?._id,
      entryType: access.ptOnly ? 'pt' : 'member',
      pt: access.ptOnly ? req.body.ptId : undefined,
      confirmedBy: req.user._id,
      time: now,
    });
    await checkin.save();

    if (customer.phone) {
      queueService.enqueue("ZALO_NOTIFICATION", {
        phone: customer.phone,
        message: `Kính chào ${customer.name}, quý khách đã check-in thành công tại phòng tập lúc ${new Date().toLocaleTimeString(
          "vi-VN"
        )}. Chúc quý khách tập luyện vui vẻ!`,
        type: "checkin",
      });
    }

    res.status(201).json({ success: true, data: checkin, member, doorAction: "open", message: access.message });
  } catch (error) {
    console.error("Lỗi tạo check-in:", error);
    res.status(500).json({ success: false, message: "Lỗi tạo check-in" });
  }
};

// Nhận diện khuôn mặt từ frame camera và check-in tự động
const recognizeFace = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: "Thiếu ảnh" });
    }

    const branchCode = req.branchCode || "HN01";
    const candidates = await getEmbeddingCandidatesForBranch(req.models, branchCode);

    if (candidates.length === 0) {
      return res.json({
        success: true,
        matched: false,
        reason: "no_enrolled_faces",
        message: "Chưa có khách hàng nào tại chi nhánh này đã đăng ký khuôn mặt",
      });
    }

    const candidatesForPython = candidates.map((c) => ({
      member_id: c.member_id,
      embedding: c.embedding,
    }));

    const setting = await req.models.Setting.findOne().select("faceMatchThreshold").lean();
    const result = await faceClient.recognize(
      req.file.buffer,
      candidatesForPython,
      branchCode,
      setting?.faceMatchThreshold
    );

    if (!result.matched) {
      return res.json({
        success: true,
        matched: false,
        reason: result.reason,
        confidence: result.best_confidence,
      });
    }

    // Cached embeddings identify the person only. Contracts are read fresh for every admission.
    const currentCustomer = await req.models.Customer.findById(result.member_id)
      .select('name code phone avatar avatarUrl activePackage').lean();
    if (!currentCustomer) return res.json({ success: true, matched: false, reason: 'customer_unavailable' });
    const now = new Date();
    const access = evaluateAccess(await loadPackages(req.models, [currentCustomer._id]), now);
    const member = presentMember(currentCustomer, access, now);
    if (!access.allowed) return res.json({ success: true, matched: true, rejected: true,
      doorAction: 'deny', warning: access.reason, confidence: result.confidence, member, message: access.message });
    const CheckIn = req.models.CheckIn;
    const Customer = req.models.Customer;

    const claimedCustomer = await Customer.findOneAndUpdate({
      _id: result.member_id,
      activePackage: currentCustomer.activePackage || null,
      $or: [{ lastAutoCheckInAt: { $exists: false } }, { lastAutoCheckInAt: { $lte: new Date(now.getTime() - 10000) } }],
    }, { $set: { lastAutoCheckInAt: now } }, { returnDocument: "after" });
    if (!claimedCustomer) {
      return res.json({ success: true, matched: true, duplicate: true, confidence: result.confidence,
        member });
    }
    const checkin = new CheckIn({
      customerId: result.member_id,
      customerName: member.name || "",
      customerCode: member.code || "",
      packageType: member.packageType || "",
      customerPackage: access.selected?._id,
      entryType: "member",
      confirmedBy: req.user._id,
      time: now,
    });
    try {
      await checkin.save();
    } catch (error) {
      await Customer.updateOne({ _id: result.member_id, lastAutoCheckInAt: now }, { $unset: { lastAutoCheckInAt: 1 } });
      throw error;
    }

    const matchedCustomer = await Customer.findById(result.member_id).select("phone name");
    if (matchedCustomer && matchedCustomer.phone) {
      queueService.enqueue("ZALO_NOTIFICATION", {
        phone: matchedCustomer.phone,
        message: `Kính chào ${matchedCustomer.name}, quý khách đã check-in thành công bằng nhận diện khuôn mặt lúc ${new Date().toLocaleTimeString(
          "vi-VN"
        )}. Chúc quý khách tập luyện vui vẻ!`,
        type: "checkin",
      });
    }

    res.json({
      success: true,
      matched: true,
      confidence: result.confidence,
      warning: null,
      doorAction: 'open',
      member,
      checkinId: checkin._id,
    });
  } catch (error) {
    if (error.code === "ECONNREFUSED" || error.code === "ECONNABORTED") {
      return res.status(503).json({
        success: false,
        message: "Dịch vụ nhận diện khuôn mặt chưa khởi động. Vui lòng chạy face-service trước.",
      });
    }
    console.error("recognizeFace error:", error.message);
    const status = error.statusCode || ([400, 413, 503].includes(error.response?.status) ? error.response.status : 500);
    res.status(status).json({ success: false, code: error.statusCode ? error.code : undefined,
      message: error.statusCode ? error.message : "Không thể xử lý nhận diện khuôn mặt lúc này" });
  }
};

module.exports = { getAll, create, getCheckInList, recognizeFace, invalidateEmbeddingCache };
