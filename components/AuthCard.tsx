import type { ReactNode } from "react";
import { ui } from "./ui-classes";

export default function AuthCard({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className={`${ui.page} flex items-center justify-center px-4 py-10`}>
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <div className="text-xs font-semibold uppercase tracking-widest text-indigo-600">
            AI Academic Project Mentor
          </div>
          <h1 className="mt-2 text-2xl font-semibold">{title}</h1>
          {subtitle ? <p className={`${ui.muted} mt-1`}>{subtitle}</p> : null}
        </div>
        <div className={ui.card}>{children}</div>
        {footer ? <div className={`${ui.muted} mt-4 text-center`}>{footer}</div> : null}
      </div>
    </div>
  );
}
