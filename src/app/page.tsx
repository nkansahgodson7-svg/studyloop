import { EarlyFetch } from "@/components/EarlyFetch";
import HomePage from "@/components/home/HomeScreen";

export default function Page() {
  return (
    <>
      <EarlyFetch urls={["/api/auth/me", "/api/me/summary", "/api/notebooks/views"]} />
      <HomePage />
    </>
  );
}
