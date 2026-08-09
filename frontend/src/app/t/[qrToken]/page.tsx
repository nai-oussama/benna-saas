import { QrScanClient } from "./qr-scan-client";

export default async function QrScanPage({
  params,
}: {
  params: Promise<{ qrToken: string }>;
}) {
  const { qrToken } = await params;
  return <QrScanClient qrToken={qrToken} />;
}
