import { PUBLIC_SITE_STRUCTURAL_CSS } from "@/lib/public-site-visual-themes";

/** Shared theme token overrides for public sites and builder preview. */
export default function PublicSiteThemeStyles() {
  return <style dangerouslySetInnerHTML={{ __html: PUBLIC_SITE_STRUCTURAL_CSS }} />;
}