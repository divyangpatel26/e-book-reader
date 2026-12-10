import { PageContainer, PageHeader } from "@/components/page-header";
import { SettingsView } from "./settings-view";

export const metadata = { title: "Settings" };

export default function Page() {
  return (
    <PageContainer>
      <PageHeader title="Settings" description="Account, reading preferences and devices." />
      <SettingsView />
    </PageContainer>
  );
}
