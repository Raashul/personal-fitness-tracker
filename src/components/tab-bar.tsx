"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { TalkButton } from "./global-voice";
import { CalendarIcon, ChartIcon, ChatIcon, TargetIcon } from "./icons";

const TABS = [
  { href: "/chat", label: "Chat", Icon: ChatIcon },
  { href: "/week", label: "Week", Icon: CalendarIcon },
  { href: "/goals", label: "Goals", Icon: TargetIcon },
  { href: "/history", label: "History", Icon: ChartIcon },
] as const;

export function TabBarView({ pathname }: { pathname: string | null }) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-[430px] border-t border-line bg-bg/95 pb-[var(--safe-bottom)] backdrop-blur"
    >
      <ul className="grid h-[var(--tabbar-h)] grid-cols-5">
        {TABS.map(({ href, label, Icon }, i) => {
          const active = pathname === href || pathname?.startsWith(`${href}/`);
          return [
            i === 2 ? (
              <li key="talk" className="flex items-center justify-center">
                <TalkButton />
              </li>
            ) : null,
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex h-full min-h-11 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                  active ? "text-accent" : "text-label hover:text-ink"
                }`}
              >
                <Icon width={22} height={22} />
                {label}
              </Link>
            </li>,
          ];
        })}
      </ul>
    </nav>
  );
}

export function TabBar() {
  return <TabBarView pathname={usePathname()} />;
}
