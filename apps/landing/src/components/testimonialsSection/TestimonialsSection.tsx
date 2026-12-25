'use client';
import './TestimonialsSection.css';
import Container from '../ui/Container';
import HeadTitle from '../headTitle/HeadTitle';

import { useSyncExternalStore } from 'react';
import { Testimonial, TestimonialCarousel } from '../ui/TestimonialCarousel';

// Only real reviews with the lawyer's consent to publish. The section stays hidden while
// this is empty; when filling it, add its link (#testimonials-section) to Header and Footer.
const testimonials: Testimonial[] = [];

const TestimonialsSection = () => {
    const reduceMotion = useSyncExternalStore(
        (callback) => {
            const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
            mediaQuery.addEventListener('change', callback);
            return () => mediaQuery.removeEventListener('change', callback);
        },
        () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        () => false
    );

    // Respect user's motion preferences — disable continuous autoplay if reduced motion is preferred
    const swiperSpeed = reduceMotion ? 500 : 5000;

    if (testimonials.length === 0) return null;

    const firstHalf = testimonials.slice(0, Math.ceil(testimonials.length / 2));
    const secondHalf = testimonials.slice(Math.ceil(testimonials.length / 2));

    return (
        <section id='testimonials-section' className='testimonials-section py-40'>
            <Container>
                <HeadTitle
                    title='آراء عملائنا'
                    desc='آراء اختارها فريق التحرير من تجارب المحامين'
                    position='center'
                />

                <div className="flex mt-32">
                    <TestimonialCarousel
                        testimonials={firstHalf}
                        reduceMotion={reduceMotion}
                        speed={swiperSpeed}
                        reverseDirection={true}
                        ariaLabel="آراء العملاء - الصف الأول"
                    />
                </div>
                <div className="flex">
                    <TestimonialCarousel
                        testimonials={secondHalf}
                        reduceMotion={reduceMotion}
                        speed={swiperSpeed}
                        reverseDirection={false}
                        ariaLabel="آراء العملاء - الصف الثاني"
                    />
                </div>
            </Container>
        </section>
    );
};

export default TestimonialsSection;
