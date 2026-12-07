import { EarlyFetch } from "@/components/EarlyFetch";

export default async function NotebookLayout({
  children,
  params
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <>
      {/^\d+$/.test(id) ? <EarlyFetch urls={[`/api/notebooks/${id}/bundle`]} /> : null}
      {children}
    </>
  );
}
