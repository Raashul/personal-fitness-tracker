import { Suspense } from "react";
import { GlobalVoiceProvider } from "@/components/global-voice";
import { TabBar, TabBarView } from "@/components/tab-bar";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative mx-auto flex min-h-dvh w-full max-w-[430px] flex-col bg-bg">
      <GlobalVoiceProvider>
        <main className="flex flex-1 flex-col pb-[calc(var(--tabbar-h)+var(--safe-bottom))]">{children}</main>
        <Suspense fallback={<TabBarView pathname={null} />}>
          <TabBar />
        </Suspense>
      </GlobalVoiceProvider>
    </div>
  );
}
