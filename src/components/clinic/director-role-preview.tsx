import { useEffect, useState, type ReactNode } from "react";
import { BookOpen, ClipboardList, GraduationCap, Home, Users, Eye, LockKeyhole, Bell, CalendarDays, CalendarClock, ChartNoAxesColumnIncreasing, Trophy, Video, Heart, BarChart3 } from "lucide-react";
import { getMyClinicStaffAccess } from "@/lib/clinic/backend-auth";
import { DirectorPricingManager } from "@/components/clinic/director-pricing-manager";

type PreviewRole = "director" | "student" | "parent" | "teacher";

const ROLE_CONTENT: Record<Exclude<PreviewRole, "director">, {
  title: string;
  subtitle: string;
  items: { icon: typeof Home; title: string; detail: string }[];
}> = {
  student: {
    title: "Student home preview",
    subtitle: "The student-facing experience, shown without signing in as or accessing another student.",
    items: [
      { icon: BookOpen, title: "Lessons", detail: "Official Mathematics Clinic topics, subtopics and lesson videos." },
      { icon: ClipboardList, title: "Practice and assignments", detail: "Practice questions, classwork and assigned tasks." },
      { icon: Trophy, title: "Competitions", detail: "Available competitions, attempts and results." },
      { icon: ChartNoAxesColumnIncreasing, title: "Progress", detail: "Learning progress, achievements and reports." },
      { icon: Video, title: "Live invited tutorials", detail: "Invitations to eligible teacher-led live classes." },
      { icon: Bell, title: "Notifications and TTT", detail: "Student notifications and personal timetable." },
    ],
  },
  parent: {
    title: "Parent home preview",
    subtitle: "The parent-facing experience. This preview does not reveal any child's private records.",
    items: [
      { icon: Users, title: "Linked children", detail: "Switch between children who have securely linked their accounts." },
      { icon: ChartNoAxesColumnIncreasing, title: "Progress reports", detail: "Review each linked child's learning progress." },
      { icon: CalendarClock, title: "Private lessons", detail: "Request and manage lessons for a child." },
      { icon: Heart, title: "Family hub", detail: "Family support and parent-child account tools." },
      { icon: Bell, title: "Parent notifications", detail: "Receive relevant updates for linked children." },
    ],
  },
  teacher: {
    title: "Teacher home preview",
    subtitle: "The teacher-facing experience, without granting teacher permissions or starting a class.",
    items: [
      { icon: GraduationCap, title: "Teacher profile", detail: "Approved teaching level, profile and teacher identity." },
      { icon: Video, title: "My tutorials", detail: "Schedule classes, manage invitations and access recordings." },
      { icon: ClipboardList, title: "Assignments", detail: "Review eligible student work and teacher tasks." },
      { icon: Users, title: "Students and mentees", detail: "Manage authorised student relationships." },
      { icon: BookOpen, title: "Teaching resources", detail: "Access approved lessons and teaching materials." },
      { icon: Bell, title: "Teacher notifications", detail: "Receive class, task and account updates." },
    ],
  },
};

export function DirectorRolePreview({ children }: { children: ReactNode }) {
  const [allowed, setAllowed] = useState(false);
  const [checked, setChecked] = useState(false);
  const [active, setActive] = useState<PreviewRole>("director");

  useEffect(() => {
    let live = true;
    void getMyClinicStaffAccess()
      .then((access) => { if (live) setAllowed(access.isDirector); })
      .catch(() => { if (live) setAllowed(false); })
      .finally(() => { if (live) setChecked(true); });
    return () => { live = false; };
  }, []);

  if (!checked || !allowed) return <>{children}</>;

  const tabs: { id: PreviewRole; label: string; icon: typeof Home }[] = [
    { id: "director", label: "Director", icon: Home },
    { id: "student", label: "Student", icon: BookOpen },
    { id: "parent", label: "Parent", icon: Users },
    { id: "teacher", label: "Teacher", icon: GraduationCap },
  ];

  return (
    <div className="space-y-3">
      <section className="rounded-2xl border border-clinic/30 bg-card p-3 shadow-sm">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-navy">Account experience</p>
            <p className="text-xs text-muted">One Mathematics Clinic app · four role views</p>
          </div>
          <span className="rounded-full bg-clinic/10 px-2 py-1 text-[10px] font-bold text-clinic">DIRECTOR ACCESS</span>
        </div>
        <div className="flex gap-1.5 overflow-x-auto overscroll-x-contain pb-1 snap-x snap-mandatory" role="tablist" aria-label="Account experience preview" style={{ WebkitOverflowScrolling: "touch" }}>
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const selected = active === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActive(tab.id)}
                className={`flex min-h-14 min-w-[76px] shrink-0 snap-start flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-xs font-bold transition ${selected ? "bg-clinic text-white shadow" : "border border-line bg-mist text-ink"}`}
              >
                <Icon size={17} />
                {tab.label}
              </button>
            );
          })}
        </div>
      </section>

      {active === "director" ? (
        <div role="tabpanel" aria-label="Director account">
          {children}
        </div>
      ) : (
        <section role="tabpanel" className="space-y-3 rounded-2xl border border-line bg-card p-4">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-clinic/10 p-2 text-clinic"><Eye size={20} /></div>
            <div>
              <h2 className="text-lg font-bold text-navy">{ROLE_CONTENT[active].title}</h2>
              <p className="mt-1 text-xs leading-5 text-muted">{ROLE_CONTENT[active].subtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-800">
            <LockKeyhole size={15} />
            Read-only preview. No account switching, payments, messages or changes are enabled.
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {ROLE_CONTENT[active].items.map((item) => {
              const Icon = item.icon;
              return (
                <article key={item.title} className="flex gap-3 rounded-xl border border-line bg-mist p-3">
                  <div className="mt-0.5 text-clinic"><Icon size={18} /></div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-navy">{item.title}</h3>
                    <p className="mt-1 text-xs leading-5 text-muted">{item.detail}</p>
                  </div>
                </article>
              );
            })}
          </div>
          <p className="text-[11px] leading-5 text-muted">
            This first preview build shows the role-specific navigation and feature areas using safe descriptive content. It does not impersonate a real user or expose live student, parent or teacher records.
          </p>
        </section>
      )}
    </div>
  );
}
