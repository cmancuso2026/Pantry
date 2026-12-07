import { Flipbook } from "@/components/Flipbook";
import { getAppData } from "@/server/data";

export const dynamic = "force-dynamic";

export default async function Home() {
  const data = await getAppData();
  return <Flipbook data={data} initialId={data.recipes[0]?.id} restoreLast />;
}
