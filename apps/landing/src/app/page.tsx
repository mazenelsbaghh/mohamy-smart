import dynamic from 'next/dynamic';
import Header from '@/components/header/Header';
import HeroSection from '@/components/heroSection/HeroSection';

const PricingPlans = dynamic(() => import('@/components/pricingPlans/PricingPlans'));
const TestimonialsSection = dynamic(() => import('@/components/testimonialsSection/TestimonialsSection'));
const ContactSection = dynamic(() => import('@/components/contactSection/ContactSection'));
const Footer = dynamic(() => import('@/components/footer/Footer'));
const FeaturesSection = dynamic(() => import('@/components/featuresSection/FeaturesSection'));
const HowToUseSection = dynamic(() => import('@/components/howToUseSection/HowToUseSection'));
const VideoGuideSection = dynamic(() => import('@/components/videoGuideSection/VideoGuideSection'));
const FaqSection = dynamic(() => import('@/components/faqSection/FaqSection'));

export default function Home() {
  return (
    <main>
      <Header />
      <HeroSection />
      <HowToUseSection />
      <VideoGuideSection />
      <PricingPlans />
      <FeaturesSection />
      <TestimonialsSection />
      <FaqSection />
      <ContactSection />
      <Footer />
    </main>
  );
};
