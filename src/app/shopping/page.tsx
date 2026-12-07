import { Flipbook } from "@/components/Flipbook";
import { getAppData } from "@/server/data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Shopping list · Pantry" };

export default async function ShoppingPage() {
  const data = await getAppData();
  return <Flipbook data={data} initialTab="shop" />;
}
