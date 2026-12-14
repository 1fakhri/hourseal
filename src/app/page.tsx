import type { Viewport } from "next";
import { Catch } from "@/components/landing/Catch";
import { Closing } from "@/components/landing/Closing";
import { Faq } from "@/components/landing/Faq";
import { Hero } from "@/components/landing/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { LandingNav } from "@/components/landing/LandingNav";
import { Never } from "@/components/landing/Never";
import { Privacy } from "@/components/landing/Privacy";
import { Problem } from "@/components/landing/Problem";
import { ReportSection } from "@/components/landing/ReportSection";
import { SealSection } from "@/components/landing/SealSection";
import { Who } from "@/components/landing/Who";
import { LandingFooter } from "@/components/landing/LandingFooter";

// the browser chrome takes the petrol field the nav and hero sit on
export const viewport: Viewport = {
  colorScheme: "light",
  themeColor: "#0c5563",
};

/**
 * The landing (build/mockups-v3/color/c/landing.html, design-direction-v3 §4): eleven sections whose fields alternate
 * petrol, white, tint and night, never two neighbours the same. Every product image is a 2x crop of the product
 * (public/landing, e2e/landing-crops.spec.ts).
 */
export default function Landing() {
  return (
    <>
      <LandingNav />
      <main id="main" tabIndex={-1} className="landing">
        <Hero />
        <Problem />
        <HowItWorks />
        <Catch />
        <ReportSection />
        <SealSection />
        <Privacy />
        <Never />
        <Who />
        <Faq />
        <Closing />
      </main>
      <LandingFooter />
    </>
  );
}
