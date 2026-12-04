import type { ReactNode } from "react";

export function ShellAperture({ open, children }: Readonly<{ open: boolean; children: ReactNode }>) {
  return (
    <div className={`shell-aperture ${open ? "shell-aperture--open" : ""}`} data-room-unlocked={open}>
      <div className="shell-aperture__left" aria-hidden="true" />
      <div className="shell-aperture__room">{children}</div>
      <div className="shell-aperture__right" aria-hidden="true" />
    </div>
  );
}
