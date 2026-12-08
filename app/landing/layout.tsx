import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Scramble Marketing | Web Design, SEO & Ads for Local Businesses",
  description:
    "Scramble designs and builds beautiful websites for local businesses, then gets them found with SEO, Google and Meta ads, content days and local listings. Book a free call.",
  openGraph: {
    title: "Scramble Marketing | Web Design, SEO & Ads for Local Businesses",
    description:
      "Beautiful websites that bring in local customers, plus the SEO, ads and social that keep them coming.",
    images: ["/work/only-vans-desktop.png"],
  },
};

export default function LandingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
