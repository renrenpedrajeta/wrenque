import WrenQueApp from "@/app/wrenque/wrenque-app";

export default async function WrenQuePage({searchParams}: {searchParams: Promise<{ended?: string}>}) {
  return <WrenQueApp ended={(await searchParams).ended} />;
}