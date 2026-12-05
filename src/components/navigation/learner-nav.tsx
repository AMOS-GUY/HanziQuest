"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  ChartNoAxesColumn,
  Home,
  Map,
  MessageSquare,
  RefreshCcw,
  ShieldCheck,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { Logo, Wordmark } from "@/components/brand/logo";
import { cn } from "@/lib/utilities/cn";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Other sections that belong to this item (the word list sits under Characters). */
  also?: string[];
}

const ITEMS: NavItem[] = [
  { href: "/home", label: "Home", icon: Home },
  { href: "/learn", label: "Learn", icon: Map },
  { href: "/review", label: "Review", icon: RefreshCcw },
  { href: "/characters", label: "Characters", icon: BookOpen, also: ["/vocabulary"] },
  { href: "/progress", label: "Progress", icon: ChartNoAxesColumn },
  { href: "/profile", label: "Profile", icon: UserRound },
];

function isActive(pathname: string, href: string, also: readonly string[] = []) {
  return [href, ...also].some((h) => pathname === h || pathname.startsWith(`${h}/`));
}

export function LearnerSidebar({ showAdmin }: { showAdmin: boolean }) {
  const pathname = usePathname();
  return (
    <aside className="border-border sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r-2 px-4 py-6 md:flex">
      <Link href="/home" className="mb-8 flex items-center gap-2 px-2" aria-label="HanziQuest home">
        <Logo size={36} />
        <Wordmark />
      </Link>
      <nav aria-label="Main" className="flex flex-col gap-1">
        {ITEMS.map(({ href, label, icon: Icon, also }) => (
          <Link
            key={href}
            href={href}
            aria-current={isActive(pathname, href, also) ? "page" : undefined}
            className={cn(
              "text-muted-foreground hover:bg-surface-muted flex items-center gap-3 rounded-xl px-3 py-2.5 font-bold transition-colors",
              isActive(pathname, href, also) && "bg-accent text-accent-foreground hover:bg-accent",
            )}
          >
            <Icon className="size-5" aria-hidden />
            {label}
          </Link>
        ))}
        <Link
          href={`/feedback?from=${encodeURIComponent(pathname)}`}
          aria-current={isActive(pathname, "/feedback") ? "page" : undefined}
          className={cn(
            "text-muted-foreground hover:bg-surface-muted mt-4 flex items-center gap-3 rounded-xl px-3 py-2.5 font-bold",
            isActive(pathname, "/feedback") && "bg-accent text-accent-foreground",
          )}
        >
          <MessageSquare className="size-5" aria-hidden />
          Feedback
        </Link>
        {showAdmin ? (
          <Link
            href="/admin"
            className="text-muted-foreground hover:bg-surface-muted mt-4 flex items-center gap-3 rounded-xl px-3 py-2.5 font-bold"
          >
            <ShieldCheck className="size-5" aria-hidden />
            Admin
          </Link>
        ) : null}
      </nav>
    </aside>
  );
}

export function LearnerBottomNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="border-border bg-surface fixed inset-x-0 bottom-0 z-40 border-t-2 pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="mx-auto flex max-w-md justify-around">
        {ITEMS.map(({ href, label, icon: Icon, also }) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={isActive(pathname, href, also) ? "page" : undefined}
              className={cn(
                "text-muted-foreground flex min-w-12 flex-col items-center gap-0.5 px-1 py-2 text-[0.7rem] font-bold",
                isActive(pathname, href, also) && "text-primary",
              )}
            >
              <Icon className="size-6" aria-hidden />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
