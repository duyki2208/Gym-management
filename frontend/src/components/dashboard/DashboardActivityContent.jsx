import { Coins, Dumbbell, LogIn, LogOut, Users } from 'lucide-react';
import { presentDashboardActivity } from '../../utils/dashboardInteractions';

const ICONS = { payment: Coins, sale: Coins, workout: Dumbbell, registration: Users, checkin: LogIn, in: LogIn, out: LogOut };

export default function DashboardActivityContent({ activity, detailed = false }) {
  const presentation = presentDashboardActivity(activity);
  const Icon = ICONS[activity.type] || Users;
  return <div className="flex min-w-0 items-start gap-3">
    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-background-light text-text-muted-light dark:bg-background-dark dark:text-text-muted-dark" aria-hidden="true"><Icon size={16} /></span>
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs text-text-muted-light dark:text-text-muted-dark">
        <span>{presentation.label}</span>
        <time dateTime={presentation.dateTime} title={presentation.fullTime} className="whitespace-nowrap tabular-nums">{detailed ? presentation.fullTime : presentation.time}</time>
      </div>
      <p className="mt-1.5 break-words text-sm font-medium leading-relaxed text-text-light dark:text-text-dark">{activity.customerName || 'Khách lẻ'}{detailed && activity.customerCode ? ` - ${activity.customerCode}` : ''}</p>
      {presentation.amount && <p className="mt-1 text-sm font-semibold tabular-nums text-text-light dark:text-text-dark">{presentation.amount}</p>}
      {presentation.description && <p className="mt-1 break-words text-pretty text-sm leading-relaxed text-text-muted-light dark:text-text-muted-dark">{presentation.description}</p>}
    </div>
  </div>;
}
