"use client";

import Link from "next/link";

type BrandProps = { href?: string; compact?: boolean; className?: string };

export default function Brand({ href = "/", compact = false, className = "" }: BrandProps) {
  return (
    <Link className={[`brand`, compact ? "brand-compact" : "", className].filter(Boolean).join(" ")} href={href} aria-label="SubnetLab home">
      <img className="brand-mark" src="/logo.svg" alt="" width="40" height="36" />
      {!compact && <span className="brand-word">Subnet<span>Lab</span></span>}
    </Link>
  );
}
