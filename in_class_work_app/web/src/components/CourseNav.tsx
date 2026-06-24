import { COURSE_APPS, type CourseAppKey } from "@/lib/courseApps";

export default function CourseNav({ current }: { current: CourseAppKey }) {
  return (
    <nav className="course-nav" aria-label="Course apps">
      <span className="brand">USC DSO 576</span>
      <div className="links">
        {COURSE_APPS.map((app) =>
          app.key === current ? (
            <span key={app.key} className="current" aria-current="page">
              {app.label}
            </span>
          ) : (
            <a key={app.key} href={app.href}>
              {app.label}
            </a>
          )
        )}
      </div>
    </nav>
  );
}
