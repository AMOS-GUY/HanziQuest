import Link from "next/link";
import { cn } from "@/lib/utilities/cn";

const TABS = [
  { href: "/characters", label: "Characters" },
  { href: "/vocabulary", label: "Words" },
] as const;

/** Switches between the character library and the word list. */
export function LibraryTabs({ current }: { current: "/characters" | "/vocabulary" }) {
  return (
    <nav aria-label="Library">
      <ul className="bg-surface-muted inline-flex gap-1 rounded-full p-1">
        {TABS.map((t) => (
          <li key={t.href}>
            <Link
              href={t.href}
              aria-current={t.href === current ? "page" : undefined}
              className={cn(
                "inline-flex min-h-10 items-center rounded-full px-4 text-sm font-bold",
                t.href === current
                  ? "bg-surface text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
