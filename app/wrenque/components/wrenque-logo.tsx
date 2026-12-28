import Image from "next/image";

export default function WrenQueLogo({ className }: { className?: string }) {
  return <Image src="/brand/wrenque-logo.png" alt="WrenQue" width={1412} height={353} sizes="(max-width: 600px) 140px, 280px" className={className} />;
}
