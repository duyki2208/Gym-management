const request = require("supertest");
const app = require("../server");
const Customer = require("../models/Customer");
const CustomerPackage = require("../models/CustomerPackage");
const CheckIn = require("../models/CheckIn");
const faceClient = require("../utils/faceServiceClient");
const { invalidateEmbeddingCache } = require("../controllers/checkInController");
const { createTestUserAndGetToken } = require("./testSetup");

const testJpeg = () => Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.from("test-image-bytes"),
]);

describe("CheckIn API Tests", () => {
  let staffToken, customerId, packageId;

  beforeEach(async () => {
    // Xóa cache embedding trước mỗi test case để tránh dữ liệu cũ
    invalidateEmbeddingCache();

    // Tạo token nhân viên
    const staff = await createTestUserAndGetToken("reception");
    staffToken = staff.token;

    // Tạo khách hàng
    const customer = new Customer({
      name: "Hội Viên CheckIn",
      code: "KH6666",
      phone: "0666666666",
      packageType: "Gói 1 Tháng",
      startDate: new Date(),
      endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      faceEmbedding: Array(512).fill(0.1) // có embedding để check-in FaceID
    });
    await customer.save();
    customerId = customer._id;

    const pkg = new CustomerPackage({
      customer: customerId,
      packageName: "Gói 1 Tháng",
      startDate: new Date(),
      endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      price: 500000,
      status: "active"
    });
    await pkg.save();
    packageId = pkg._id;

    customer.activePackage = packageId;
    await customer.save();
  });

  it('filters check-in history by member identity and rejects malformed IDs', async () => {
    const otherId = new (require('mongoose').Types.ObjectId)();
    await CheckIn.create([
      { customerId, customerName: 'Member', customerCode: 'KH6666', time: new Date() },
      { customerId: otherId, customerName: 'Other', customerCode: 'KH9999', time: new Date() },
    ]);
    const response = await request(app).get('/api/v1/checkins')
      .query({ customerId: String(customerId) }).set('Authorization', `Bearer ${staffToken}`);
    expect(response.status).toBe(200);
    expect(response.body.data.total).toBe(1);
    expect(response.body.data.checkins[0].customerId).toBe(String(customerId));
    const invalid = await request(app).get('/api/v1/checkins').query({ customerId: 'invalid' })
      .set('Authorization', `Bearer ${staffToken}`);
    expect(invalid.status).toBe(400);
  });

  const makePT = async () => CustomerPackage.create({ customer: customerId, packageName: 'PT 10 buổi',
    packageKind: 'session', startDate: new Date(Date.now() - 86400000),
    endDate: new Date(Date.now() + 30 * 86400000), price: 1000000, remainingSessions: 10, status: 'active' });

  it('uses member contract for list and admission even when customer projection points at PT', async () => {
    const pt = await makePT();
    await Customer.findByIdAndUpdate(customerId, { activePackage: pt._id, packageType: pt.packageName });
    const list = await request(app).get('/api/v1/checkins/checkin-list').set('Authorization', `Bearer ${staffToken}`);
    expect(list.body.data.customers[0].packageType).toBe('Gói 1 Tháng');
    const result = await request(app).post('/api/v1/checkins').set('Authorization', `Bearer ${staffToken}`).send({ customerId });
    expect(result.body.doorAction).toBe('open');
    expect(result.body.data.customerPackage).toBe(String(packageId));
    expect((await CustomerPackage.findById(pt._id)).remainingSessions).toBe(10);
  });

  it.each(['expired', 'frozen', 'pending', 'transferred'])('denies manual admission for %s without writing attendance', async status => {
    await CustomerPackage.findByIdAndUpdate(packageId, { status });
    const result = await request(app).post('/api/v1/checkins').set('Authorization', `Bearer ${staffToken}`).send({ customerId });
    expect(result.body.rejected).toBe(true);
    expect(result.body.doorAction).toBe('deny');
    expect(await CheckIn.countDocuments()).toBe(0);
  });

  it('denies expired member even with usable PT and reports remaining sessions', async () => {
    await CustomerPackage.findByIdAndUpdate(packageId, { status: 'expired' });
    await makePT();
    const trainer = await createTestUserAndGetToken('pt');
    const result = await request(app).post('/api/v1/checkins').set('Authorization', `Bearer ${staffToken}`)
      .send({ customerId, ptId: trainer.user._id });
    expect(result.body.rejected).toBe(true);
    expect(result.body.member.access.ptWarning).toContain('10');
    expect(await CheckIn.countDocuments()).toBe(0);
  });

  it('requires a valid PT confirmation for PT-only entry and never deducts sessions', async () => {
    await CustomerPackage.deleteMany({ customer: customerId });
    const pt = await makePT();
    const trainer = await createTestUserAndGetToken('pt');
    const pending = await request(app).post('/api/v1/checkins').set('Authorization', `Bearer ${staffToken}`).send({ customerId });
    expect(pending.body.member.access.reason).toBe('pt_confirmation_required');
    expect(await CheckIn.countDocuments()).toBe(0);
    const result = await request(app).post('/api/v1/checkins').set('Authorization', `Bearer ${staffToken}`)
      .send({ customerId, ptId: trainer.user._id });
    expect(result.status).toBe(201);
    expect(result.body.doorAction).toBe('open');
    expect(result.body.data.entryType).toBe('pt');
    expect(result.body.data.pt).toBe(String(trainer.user._id));
    expect((await CustomerPackage.findById(pt._id)).remainingSessions).toBe(10);
  });

  it('does not let sale confirm PT-only entry', async () => {
    await CustomerPackage.deleteMany({ customer: customerId });
    await makePT();
    const trainer = await createTestUserAndGetToken('pt');
    const sale = await createTestUserAndGetToken('sale');
    const result = await request(app).post('/api/v1/checkins').set('Authorization', `Bearer ${sale.token}`)
      .send({ customerId, ptId: trainer.user._id });
    expect(result.status).toBe(403);
    expect(await CheckIn.countDocuments()).toBe(0);
  });

  it('denies PT-only FaceID until staff confirmation', async () => {
    await CustomerPackage.deleteMany({ customer: customerId });
    await makePT();
    faceClient.recognize.mockResolvedValueOnce({ matched: true, member_id: String(customerId), confidence: 0.95 });
    const result = await request(app).post('/api/v1/checkins/recognize').set('Authorization', `Bearer ${staffToken}`).attach('image', testJpeg(), 'frame.jpg');
    expect(result.body.rejected).toBe(true);
    expect(result.body.doorAction).toBe('deny');
    expect(result.body.member.access.reason).toBe('pt_confirmation_required');
    expect(await CheckIn.countDocuments()).toBe(0);
  });

  it('rejects an exhausted legacy PT-only package even without a template reference', async () => {
    await CustomerPackage.deleteMany({ customer: customerId });
    const pt = await makePT();
    await CustomerPackage.findByIdAndUpdate(pt._id, { $unset: { packageKind: 1 }, remainingSessions: 0 });
    const result = await request(app).post('/api/v1/checkins').set('Authorization', `Bearer ${staffToken}`).send({ customerId });
    expect(result.body.member.access.reason).toBe('exhausted');
    expect(result.body.doorAction).toBe('deny');
    expect(await CheckIn.countDocuments()).toBe(0);
  });

  describe("POST /api/v1/checkins - Check-in thủ công", () => {
    it("Tạo bản ghi check-in thành công", async () => {
      const res = await request(app)
        .post("/api/v1/checkins")
        .set("Authorization", `Bearer ${staffToken}`)
        .send({ customerId: customerId });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.customerName).toBe("Hội Viên CheckIn");
      expect(res.body.data.customerCode).toBe("KH6666");

      const dbCheckIn = await CheckIn.findOne({ customerId: customerId });
      expect(dbCheckIn).toBeDefined();
    });
  });

  describe("POST /api/v1/checkins/recognize - Check-in tự động (FaceID)", () => {
    it("Nhận diện khuôn mặt thành công và không có cảnh báo đối với gói active", async () => {
      // Mock result match thành công
      faceClient.recognize.mockResolvedValueOnce({
        matched: true,
        member_id: customerId.toString(),
        confidence: 0.92
      });

      const res = await request(app)
        .post("/api/v1/checkins/recognize")
        .set("Authorization", `Bearer ${staffToken}`)
        .attach("image", testJpeg(), "frame.jpg");

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.matched).toBe(true);
      expect(res.body.warning).toBeNull();
      expect(res.body.member.name).toBe("Hội Viên CheckIn");
      expect(faceClient.recognize).toHaveBeenCalledWith(
        expect.any(Buffer),
        expect.any(Array),
        "HN01",
        undefined
      );

      // Đảm bảo check-in được lưu vào DB
      const dbCheckIn = await CheckIn.findOne({ customerId: customerId });
      expect(dbCheckIn).toBeDefined();
    });

    it("Trả về cờ cảnh báo 'expired' nếu gói tập của khách hàng đã quá hạn", async () => {
      // Sửa gói tập hết hạn
      await Customer.findByIdAndUpdate(customerId, { endDate: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000) });
      await CustomerPackage.findByIdAndUpdate(packageId, { 
        endDate: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
        status: "expired" 
      });

      faceClient.recognize.mockResolvedValueOnce({
        matched: true,
        member_id: customerId.toString(),
        confidence: 0.95
      });

      const res = await request(app)
        .post("/api/v1/checkins/recognize")
        .set("Authorization", `Bearer ${staffToken}`)
        .attach("image", testJpeg(), "frame.jpg");

      expect(res.status).toBe(200);
      expect(res.body.matched).toBe(true);
      expect(res.body.warning).toBe("expired");
      expect(res.body.rejected).toBe(true);
      expect(await CheckIn.countDocuments()).toBe(0);
    });

    it("Trả về cờ cảnh báo 'frozen' nếu gói tập của khách hàng đang bảo lưu", async () => {
      // Sửa gói tập bảo lưu
      await CustomerPackage.findByIdAndUpdate(packageId, { status: "frozen" });

      faceClient.recognize.mockResolvedValueOnce({
        matched: true,
        member_id: customerId.toString(),
        confidence: 0.94
      });

      const res = await request(app)
        .post("/api/v1/checkins/recognize")
        .set("Authorization", `Bearer ${staffToken}`)
        .attach("image", testJpeg(), "frame.jpg");

      expect(res.status).toBe(200);
      expect(res.body.matched).toBe(true);
      expect(res.body.warning).toBe("frozen");
      expect(res.body.rejected).toBe(true);
      expect(await CheckIn.countDocuments()).toBe(0);
    });
  });
});
