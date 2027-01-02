import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SharedCollectionView } from "@/components/shared-collection-view";
import { getSharedCollection } from "@/lib/server/collections";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type SharedCollectionPageProps = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata({
  params,
}: SharedCollectionPageProps): Promise<Metadata> {
  const { id } = await params;
  const collection = getSharedCollection(id);
  if (!collection) {
    return {
      title: "collection not found — pond",
      description: "This shared collection is missing or has been unpublished.",
      robots: { index: false, follow: false },
    };
  }

  const countLabel = `${collection.itemCount} ${collection.itemCount === 1 ? "link" : "links"}`;
  const description = collection.description
    ? `${collection.description} · ${countLabel} in this shared pond collection.`
    : `${countLabel} shared in "${collection.title}" on pond.`;

  return {
    title: `${collection.title} · ${countLabel} — pond`,
    description,
    openGraph: {
      title: `${collection.title} · ${countLabel}`,
      description,
      type: "website",
      siteName: "pond",
    },
    twitter: {
      card: "summary",
      title: collection.title,
      description,
    },
  };
}

export default async function SharedCollectionPage({ params }: SharedCollectionPageProps) {
  const { id } = await params;
  const collection = getSharedCollection(id);
  if (!collection) notFound();
  return <SharedCollectionView collection={collection} />;
}
