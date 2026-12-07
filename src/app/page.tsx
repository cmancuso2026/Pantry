import { Flipbook } from "@/components/Flipbook";
import { ViewRenderer } from "@/components/views/ViewRenderer";
import { ViewTabs } from "@/components/views/ViewTabs";
import { getAppData } from "@/server/data";

export const dynamic = "force-dynamic";

/** Home: the default saved view, or every recipe as flip cards (the legacy page) when none is set. */
export default async function Home() {
  const data = await getAppData();
  const def = data.views.find((v) => v.isDefault);
  if (def) return <ViewRenderer data={data} view={def} path="/" />;
  return <Flipbook data={data} initialId={data.recipes[0]?.id} restoreLast nav={data.views.length ? <ViewTabs views={data.views} current={null} /> : undefined} />;
}
