import { NotebookSkeleton } from "@/components/notebook/NotebookSkeleton";

/**
 * The notebook route is rendered per request, so without a loading boundary a
 * tap waited on a full server round trip (a cold serverless start on Vercel)
 * before anything moved. With this file Next.js prefetches the shell for each
 * visible notebook link and commits the screen the moment it is tapped.
 *
 * It sits in the (overview) group so chat and quiz screens under the same
 * notebook keep their own loading states instead of this one.
 */
export default function NotebookLoading() {
  return <NotebookSkeleton />;
}
