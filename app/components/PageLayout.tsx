"use client";

import React from "react";
import { usePathname } from "next/navigation";
import styles from "./PageLayout.module.css";

export default function PageLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  if (pathname === "/coming-soon" || pathname === "/" || pathname === "/about-us" || pathname === "/mock-draft") {
    return <>{children}</>;
  }

  const wrapperClass =
    pathname === "/statistics" ? `${styles.wrapper} ${styles.wrapperStatistics}` : styles.wrapper;

  return <div className={wrapperClass}>{children}</div>;
}
