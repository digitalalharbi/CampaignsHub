import { Car, Coffee, Dumbbell, Gamepad2, GraduationCap, HeartPulse, Home, Laugh, Plane, Shirt, Smartphone, Sparkles, Tag, UtensilsCrossed, type LucideIcon } from 'lucide-react'

/** A picture for a category by the words in its name, in either language. Nothing is listed as a category here. */
const LOOKS: Array<[RegExp, LucideIcon]> = [
  [/beauty|makeup|جمال|مكياج|عناية/i, Sparkles], [/food|cook|طعام|أكل|مطاعم|طبخ/i, UtensilsCrossed], [/comedy|entertain|كوميد|ترفيه/i, Laugh],
  [/life|يوميات|نمط/i, Coffee], [/fashion|أزياء|موضة/i, Shirt], [/tech|تقني/i, Smartphone], [/sport|fitness|رياض|لياقة/i, Dumbbell],
  [/travel|سفر|سياحة/i, Plane], [/gam|ألعاب/i, Gamepad2], [/health|صحة|طب/i, HeartPulse], [/car|auto|سيارات/i, Car],
  [/home|furniture|منزل|أثاث/i, Home], [/educat|تعليم/i, GraduationCap],
]

export function categoryLook(name: string): { Icon: LucideIcon; tone: number } {
  const tone = [...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 5

  return { Icon: LOOKS.find(([words]) => words.test(name))?.[1] ?? Tag, tone }
}
