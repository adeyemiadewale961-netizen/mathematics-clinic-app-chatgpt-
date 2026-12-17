export type FormulaPracticeQuestion = {
  id: string;
  topic: string;
  formulaName: string;
  formula: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
};

type Built = { prompt: string; answer: number; unit?: string; working: string };
type FormulaFamily = { topic: string; name: string; formula: string; build: (n: number) => Built };
const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const fmt = (n: number) => Number.isInteger(round(n)) ? String(round(n)) : String(round(n));
const families: FormulaFamily[] = [
  {topic:"Mensuration — Plane Shapes",name:"Area of a square",formula:"A = s²",build:n=>{const s=n+2;return{prompt:`A square has side length ${s} cm. Find its area.`,answer:s*s,unit:"cm²",working:`A = s² = ${s}² = ${s*s} cm².`}}},
  {topic:"Mensuration — Plane Shapes",name:"Perimeter of a square",formula:"P = 4s",build:n=>{const s=n+3;return{prompt:`A square has side length ${s} cm. Find its perimeter.`,answer:4*s,unit:"cm",working:`P = 4s = 4 × ${s} = ${4*s} cm.`}}},
  {topic:"Mensuration — Plane Shapes",name:"Area of a rectangle",formula:"A = l × w",build:n=>{const l=n+5,w=n+2;return{prompt:`A rectangle is ${l} cm long and ${w} cm wide. Find its area.`,answer:l*w,unit:"cm²",working:`A = l × w = ${l} × ${w} = ${l*w} cm².`}}},
  {topic:"Mensuration — Plane Shapes",name:"Perimeter of a rectangle",formula:"P = 2(l + w)",build:n=>{const l=n+6,w=n+2;return{prompt:`A rectangle has length ${l} cm and width ${w} cm. Find its perimeter.`,answer:2*(l+w),unit:"cm",working:`P = 2(l + w) = 2(${l} + ${w}) = ${2*(l+w)} cm.`}}},
  {topic:"Mensuration — Plane Shapes",name:"Area of a triangle",formula:"A = ½bh",build:n=>{const b=n+4,h=n+3;return{prompt:`A triangle has base ${b} cm and perpendicular height ${h} cm. Find its area.`,answer:b*h/2,unit:"cm²",working:`A = ½bh = ½ × ${b} × ${h} = ${fmt(b*h/2)} cm².`}}},
  {topic:"Mensuration — Plane Shapes",name:"Area of a parallelogram",formula:"A = bh",build:n=>{const b=n+4,h=n+2;return{prompt:`A parallelogram has base ${b} cm and perpendicular height ${h} cm. Find its area.`,answer:b*h,unit:"cm²",working:`A = bh = ${b} × ${h} = ${b*h} cm².`}}},
  {topic:"Mensuration — Plane Shapes",name:"Area of a trapezium",formula:"A = ½(a + b)h",build:n=>{const a=n+3,b=n+7,h=n+2;return{prompt:`A trapezium has parallel sides ${a} cm and ${b} cm, and height ${h} cm. Find its area.`,answer:(a+b)*h/2,unit:"cm²",working:`A = ½(a+b)h = ½(${a}+${b})×${h} = ${fmt((a+b)*h/2)} cm².`}}},
  {topic:"Mensuration — Plane Shapes",name:"Area of a rhombus",formula:"A = ½d₁d₂",build:n=>{const a=n+4,b=n+6;return{prompt:`The diagonals of a rhombus are ${a} cm and ${b} cm. Find its area.`,answer:a*b/2,unit:"cm²",working:`A = ½d₁d₂ = ½ × ${a} × ${b} = ${fmt(a*b/2)} cm².`}}},
  {topic:"Mensuration — Plane Shapes",name:"Area of a kite",formula:"A = ½d₁d₂",build:n=>{const a=n+5,b=n+3;return{prompt:`A kite has diagonals ${a} cm and ${b} cm. Find its area.`,answer:a*b/2,unit:"cm²",working:`A = ½d₁d₂ = ½ × ${a} × ${b} = ${fmt(a*b/2)} cm².`}}},
  {topic:"Mensuration — Plane Shapes",name:"Area of a circle",formula:"A = πr²",build:n=>{const r=n+2;return{prompt:`Find the area of a circle of radius ${r} cm. Use π = 22/7.`,answer:22/7*r*r,unit:"cm²",working:`A = πr² = 22/7 × ${r}² = ${fmt(22/7*r*r)} cm².`}}},
  {topic:"Mensuration — Plane Shapes",name:"Circumference of a circle",formula:"C = 2πr",build:n=>{const r=n+7;return{prompt:`Find the circumference of a circle of radius ${r} cm. Use π = 22/7.`,answer:2*22/7*r,unit:"cm",working:`C = 2πr = 2 × 22/7 × ${r} = ${fmt(2*22/7*r)} cm.`}}},
  {topic:"Mensuration — Plane Shapes",name:"Area of a semicircle",formula:"A = ½πr²",build:n=>{const r=n+2;return{prompt:`Find the area of a semicircle of radius ${r} cm. Use π = 22/7.`,answer:11/7*r*r,unit:"cm²",working:`A = ½πr² = ½ × 22/7 × ${r}² = ${fmt(11/7*r*r)} cm².`}}},
  {topic:"Mensuration — Plane Shapes",name:"Area of a sector",formula:"A = (θ/360°)πr²",build:n=>{const r=n+3,theta=30+30*(n%5);return{prompt:`A sector has radius ${r} cm and angle ${theta}°. Find its area using π = 22/7.`,answer:theta/360*22/7*r*r,unit:"cm²",working:`A = (θ/360°)πr² = (${theta}/360) × 22/7 × ${r}² = ${fmt(theta/360*22/7*r*r)} cm².`}}},
  {topic:"Mensuration — Plane Shapes",name:"Arc length",formula:"L = (θ/360°)2πr",build:n=>{const r=n+5,theta=30+30*(n%6);return{prompt:`Find the arc length subtended by ${theta}° at the centre of a circle of radius ${r} cm. Use π = 22/7.`,answer:theta/360*2*22/7*r,unit:"cm",working:`L = (θ/360°)2πr = (${theta}/360) × 2 × 22/7 × ${r} = ${fmt(theta/360*2*22/7*r)} cm.`}}},
  {topic:"Mensuration — Solid Shapes",name:"Volume of a cube",formula:"V = s³",build:n=>{const s=n+2;return{prompt:`A cube has edge length ${s} cm. Find its volume.`,answer:s**3,unit:"cm³",working:`V = s³ = ${s}³ = ${s**3} cm³.`}}},
  {topic:"Mensuration — Solid Shapes",name:"Volume of a cuboid",formula:"V = lwh",build:n=>{const l=n+2,w=n+3,h=n+4;return{prompt:`A cuboid measures ${l} cm by ${w} cm by ${h} cm. Find its volume.`,answer:l*w*h,unit:"cm³",working:`V = lwh = ${l} × ${w} × ${h} = ${l*w*h} cm³.`}}},
  {topic:"Mensuration — Solid Shapes",name:"Volume of a cylinder",formula:"V = πr²h",build:n=>{const r=n+1,h=n+3;return{prompt:`A cylinder has radius ${r} cm and height ${h} cm. Find its volume using π = 22/7.`,answer:22/7*r*r*h,unit:"cm³",working:`V = πr²h = 22/7 × ${r}² × ${h} = ${fmt(22/7*r*r*h)} cm³.`}}},
  {topic:"Mensuration — Solid Shapes",name:"Volume of a cone",formula:"V = ⅓πr²h",build:n=>{const r=n+2,h=3*(n+2);return{prompt:`A cone has radius ${r} cm and vertical height ${h} cm. Find its volume using π = 22/7.`,answer:22/7*r*r*h/3,unit:"cm³",working:`V = ⅓πr²h = ⅓ × 22/7 × ${r}² × ${h} = ${fmt(22/7*r*r*h/3)} cm³.`}}},
  {topic:"Mensuration — Solid Shapes",name:"Volume of a sphere",formula:"V = ⁴⁄₃πr³",build:n=>{const r=n+2;return{prompt:`Find the volume of a sphere of radius ${r} cm. Use π = 22/7.`,answer:4/3*22/7*r**3,unit:"cm³",working:`V = ⁴⁄₃πr³ = 4/3 × 22/7 × ${r}³ = ${fmt(4/3*22/7*r**3)} cm³.`}}},
  {topic:"Mensuration — Solid Shapes",name:"Volume of a hemisphere",formula:"V = ⅔πr³",build:n=>{const r=n+2;return{prompt:`Find the volume of a hemisphere of radius ${r} cm. Use π = 22/7.`,answer:2/3*22/7*r**3,unit:"cm³",working:`V = ⅔πr³ = 2/3 × 22/7 × ${r}³ = ${fmt(2/3*22/7*r**3)} cm³.`}}},
  {topic:"Mensuration — Solid Shapes",name:"Volume of a pyramid",formula:"V = ⅓ × base area × h",build:n=>{const b=n+3,h=3*(n+2);return{prompt:`A pyramid has base area ${b*b} cm² and perpendicular height ${h} cm. Find its volume.`,answer:b*b*h/3,unit:"cm³",working:`V = ⅓ × base area × h = ⅓ × ${b*b} × ${h} = ${b*b*h/3} cm³.`}}},
  {topic:"Mensuration — Solid Shapes",name:"Total surface area of a cube",formula:"TSA = 6s²",build:n=>{const s=n+2;return{prompt:`Find the total surface area of a cube with edge ${s} cm.`,answer:6*s*s,unit:"cm²",working:`TSA = 6s² = 6 × ${s}² = ${6*s*s} cm².`}}},
  {topic:"Mensuration — Solid Shapes",name:"Total surface area of a cuboid",formula:"TSA = 2(lw + lh + wh)",build:n=>{const l=n+2,w=n+3,h=n+4;return{prompt:`Find the total surface area of a cuboid measuring ${l} cm × ${w} cm × ${h} cm.`,answer:2*(l*w+l*h+w*h),unit:"cm²",working:`TSA = 2(lw+lh+wh) = 2(${l*w}+${l*h}+${w*h}) = ${2*(l*w+l*h+w*h)} cm².`}}},
  {topic:"Mensuration — Solid Shapes",name:"Curved surface area of a cylinder",formula:"CSA = 2πrh",build:n=>{const r=n+2,h=n+4;return{prompt:`Find the curved surface area of a cylinder with radius ${r} cm and height ${h} cm. Use π = 22/7.`,answer:2*22/7*r*h,unit:"cm²",working:`CSA = 2πrh = 2 × 22/7 × ${r} × ${h} = ${fmt(2*22/7*r*h)} cm².`}}},
  {topic:"Mensuration — Solid Shapes",name:"Total surface area of a cylinder",formula:"TSA = 2πr(h + r)",build:n=>{const r=n+2,h=n+4;return{prompt:`Find the total surface area of a closed cylinder with radius ${r} cm and height ${h} cm. Use π = 22/7.`,answer:2*22/7*r*(h+r),unit:"cm²",working:`TSA = 2πr(h+r) = 2 × 22/7 × ${r} × (${h}+${r}) = ${fmt(2*22/7*r*(h+r))} cm².`}}},
  {topic:"Mensuration — Solid Shapes",name:"Curved surface area of a cone",formula:"CSA = πrl",build:n=>{const r=n+3,l=r+4;return{prompt:`A cone has radius ${r} cm and slant height ${l} cm. Find its curved surface area using π = 22/7.`,answer:22/7*r*l,unit:"cm²",working:`CSA = πrl = 22/7 × ${r} × ${l} = ${fmt(22/7*r*l)} cm².`}}},
  {topic:"Mensuration — Solid Shapes",name:"Total surface area of a cone",formula:"TSA = πr(l + r)",build:n=>{const r=n+2,l=r+5;return{prompt:`A cone has radius ${r} cm and slant height ${l} cm. Find its total surface area using π = 22/7.`,answer:22/7*r*(l+r),unit:"cm²",working:`TSA = πr(l+r) = 22/7 × ${r} × (${l}+${r}) = ${fmt(22/7*r*(l+r))} cm².`}}},
  {topic:"Mensuration — Solid Shapes",name:"Surface area of a sphere",formula:"A = 4πr²",build:n=>{const r=n+2;return{prompt:`Find the surface area of a sphere of radius ${r} cm. Use π = 22/7.`,answer:4*22/7*r*r,unit:"cm²",working:`A = 4πr² = 4 × 22/7 × ${r}² = ${fmt(4*22/7*r*r)} cm².`}}},
  {topic:"Mensuration — Solid Shapes",name:"Total surface area of a hemisphere",formula:"TSA = 3πr²",build:n=>{const r=n+2;return{prompt:`Find the total surface area of a solid hemisphere of radius ${r} cm. Use π = 22/7.`,answer:3*22/7*r*r,unit:"cm²",working:`TSA = 3πr² = 3 × 22/7 × ${r}² = ${fmt(3*22/7*r*r)} cm².`}}},
  {topic:"Trigonometry",name:"Sine ratio",formula:"sin θ = opposite / hypotenuse",build:n=>{const o=3+n%5,h=o+4;return{prompt:`In a right-angled triangle, the opposite side to θ is ${o} cm and the hypotenuse is ${h} cm. Find sin θ.`,answer:o/h,working:`sin θ = opposite/hypotenuse = ${o}/${h} = ${fmt(o/h)}.`}}},
  {topic:"Trigonometry",name:"Cosine ratio",formula:"cos θ = adjacent / hypotenuse",build:n=>{const a=4+n%5,h=a+3;return{prompt:`In a right-angled triangle, the adjacent side to θ is ${a} cm and the hypotenuse is ${h} cm. Find cos θ.`,answer:a/h,working:`cos θ = adjacent/hypotenuse = ${a}/${h} = ${fmt(a/h)}.`}}},
  {topic:"Trigonometry",name:"Tangent ratio",formula:"tan θ = opposite / adjacent",build:n=>{const o=3+n%6,a=4+n%5;return{prompt:`In a right-angled triangle, the opposite side is ${o} cm and the adjacent side is ${a} cm. Find tan θ.`,answer:o/a,working:`tan θ = opposite/adjacent = ${o}/${a} = ${fmt(o/a)}.`}}},
  {topic:"Trigonometry",name:"Sine rule",formula:"a/sin A = b/sin B = c/sin C",build:n=>{const a=n+4;return{prompt:`In a triangle, side a = ${a} cm, angle A = 30° and angle B = 90°. Using the sine rule, find side b.`,answer:a/Math.sin(Math.PI/6),working:`a/sin A = b/sin B, so b = a sin B/sin A = ${a} × 1 ÷ 0.5 = ${2*a} cm.`}}},
  {topic:"Trigonometry",name:"Cosine rule",formula:"c² = a² + b² − 2ab cos C",build:n=>{const a=n+3,b=n+4;return{prompt:`Two sides of a triangle are ${a} cm and ${b} cm with included angle 90°. Find the square of the opposite side.`,answer:a*a+b*b,unit:"cm²",working:`c² = a²+b²−2ab cos 90° = ${a*a}+${b*b} = ${a*a+b*b} cm².`}}},
  {topic:"Trigonometry",name:"Area of a triangle using sine",formula:"A = ½ab sin C",build:n=>{const a=n+3,b=n+5;return{prompt:`Two sides of a triangle are ${a} cm and ${b} cm with included angle 30°. Find its area.`,answer:a*b*0.5*0.5,unit:"cm²",working:`A = ½ab sin C = ½ × ${a} × ${b} × 0.5 = ${fmt(a*b/4)} cm².`}}},
  {topic:"Trigonometry",name:"Pythagorean trigonometric identity",formula:"sin²θ + cos²θ = 1",build:n=>{const x=(n%8+1)/10;return{prompt:`If sin θ = ${fmt(x)}, find cos²θ for an acute angle θ.`,answer:1-x*x,working:`sin²θ+cos²θ=1, so cos²θ=1−${fmt(x*x)}=${fmt(1-x*x)}.`}}},
  {topic:"Trigonometry",name:"Double-angle sine identity",formula:"sin 2θ = 2sin θ cos θ",build:n=>{const s=0.2+(n%5)*0.1,c=0.9-(n%5)*0.1;return{prompt:`If sin θ = ${fmt(s)} and cos θ = ${fmt(c)}, find sin 2θ.`,answer:2*s*c,working:`sin 2θ = 2sin θ cos θ = 2 × ${fmt(s)} × ${fmt(c)} = ${fmt(2*s*c)}.`}}},
  {topic:"Algebra — Sequences and Series",name:"Nth term of an arithmetic progression",formula:"Tₙ = a + (n − 1)d",build:n=>{const a=n+1,d=n%5+2,k=n%8+5;return{prompt:`An arithmetic progression has first term ${a} and common difference ${d}. Find its ${k}th term.`,answer:a+(k-1)*d,working:`Tₙ=a+(n−1)d=${a}+(${k}−1)×${d}=${a+(k-1)*d}.`}}},
  {topic:"Algebra — Sequences and Series",name:"Sum of an arithmetic progression",formula:"Sₙ = n/2[2a + (n − 1)d]",build:n=>{const a=n+1,d=n%4+2,k=n%7+4;return{prompt:`Find the sum of the first ${k} terms of an AP with first term ${a} and common difference ${d}.`,answer:k/2*(2*a+(k-1)*d),working:`Sₙ=n/2[2a+(n−1)d]=${k}/2[2×${a}+(${k}−1)×${d}]=${fmt(k/2*(2*a+(k-1)*d))}.`}}},
  {topic:"Algebra — Sequences and Series",name:"Nth term of a geometric progression",formula:"Tₙ = arⁿ⁻¹",build:n=>{const a=n%5+2,r=2,k=n%5+3;return{prompt:`A GP has first term ${a} and common ratio ${r}. Find its ${k}th term.`,answer:a*r**(k-1),working:`Tₙ=arⁿ⁻¹=${a}×${r}^${k-1}=${a*r**(k-1)}.`}}},
  {topic:"Algebra — Sequences and Series",name:"Sum of a finite geometric progression",formula:"Sₙ = a(rⁿ − 1)/(r − 1), r ≠ 1",build:n=>{const a=n%4+1,r=2,k=n%5+3;return{prompt:`Find the sum of the first ${k} terms of a GP with first term ${a} and common ratio 2.`,answer:a*(2**k-1),working:`Sₙ=a(rⁿ−1)/(r−1)=${a}(2^${k}−1)/(2−1)=${a*(2**k-1)}.`}}},
  {topic:"Algebra — Quadratic Equations",name:"Discriminant of a quadratic",formula:"Δ = b² − 4ac",build:n=>{const a=1,b=n%7+2,c=n%5+1;return{prompt:`Find the discriminant of ${a}x² + ${b}x + ${c} = 0.`,answer:b*b-4*a*c,working:`Δ=b²−4ac=${b}²−4×${a}×${c}=${b*b-4*a*c}.`}}},
  {topic:"Algebra — Quadratic Equations",name:"Sum of roots of a quadratic",formula:"α + β = −b/a",build:n=>{const a=n%4+1,b=n+3;return{prompt:`For ${a}x² + ${b}x + 2 = 0, find the sum of its roots.`,answer:-b/a,working:`α+β=−b/a=−${b}/${a}=${fmt(-b/a)}.`}}},
  {topic:"Algebra — Quadratic Equations",name:"Product of roots of a quadratic",formula:"αβ = c/a",build:n=>{const a=n%4+1,c=n+5;return{prompt:`For ${a}x² + 3x + ${c} = 0, find the product of its roots.`,answer:c/a,working:`αβ=c/a=${c}/${a}=${fmt(c/a)}.`}}},
  {topic:"Coordinate Geometry",name:"Distance between two points",formula:"d = √[(x₂ − x₁)² + (y₂ − y₁)²]",build:n=>{const x=n%7+1,y=n%5+2;return{prompt:`Find the distance between (0, 0) and (${3*x}, ${4*y}).`,answer:Math.sqrt((3*x)**2+(4*y)**2),working:`d=√[(x₂−x₁)²+(y₂−y₁)²]=√(${(3*x)**2}+${(4*y)**2})=${fmt(Math.sqrt((3*x)**2+(4*y)**2))}.`}}},
  {topic:"Coordinate Geometry",name:"Gradient of a straight line",formula:"m = (y₂ − y₁)/(x₂ − x₁)",build:n=>{const m=n%8+1,x=n+2;return{prompt:`A line passes through (${x}, 2) and (${x+3}, ${2+3*m}). Find its gradient.`,answer:m,working:`m=(y₂−y₁)/(x₂−x₁)=(${2+3*m}−2)/(${x+3}−${x})=${m}.`}}},
  {topic:"Coordinate Geometry",name:"Midpoint of a line segment — x-coordinate",formula:"xₘ = (x₁ + x₂)/2",build:n=>{const x=n+2,y=n+8;return{prompt:`Find the x-coordinate of the midpoint of the segment joining (${x}, 3) and (${y}, 7).`,answer:(x+y)/2,working:`xₘ=(x₁+x₂)/2=(${x}+${y})/2=${fmt((x+y)/2)}.`}}},
  {topic:"Coordinate Geometry",name:"Equation of a straight line",formula:"y − y₁ = m(x − x₁)",build:n=>{const m=n%5+1,c=n+2;return{prompt:`A line has gradient ${m} and passes through (0, ${c}). Find y when x = 2.`,answer:2*m+c,working:`y=mx+c=${m}×2+${c}=${2*m+c}.`}}},
  {topic:"Financial Mathematics",name:"Simple interest",formula:"I = PRT/100",build:n=>{const p=(n+2)*100,r=n%8+2,t=n%4+1;return{prompt:`Find the simple interest on ₦${p.toLocaleString("en-NG")} at ${r}% per annum for ${t} years.`,answer:p*r*t/100,unit:"₦",working:`I=PRT/100=${p}×${r}×${t}/100=₦${fmt(p*r*t/100)}.`}}},
  {topic:"Financial Mathematics",name:"Compound amount",formula:"A = P(1 + r/100)ⁿ",build:n=>{const p=(n+1)*100,r=10,k=n%3+1;return{prompt:`Find the amount on ₦${p.toLocaleString("en-NG")} invested at 10% compound interest per annum for ${k} years.`,answer:p*(1.1**k),unit:"₦",working:`A=P(1+r/100)ⁿ=${p}(1.1)^${k}=₦${fmt(p*(1.1**k))}.`}}},
  {topic:"Financial Mathematics",name:"Depreciated value",formula:"V = P(1 − r/100)ⁿ",build:n=>{const p=(n+5)*1000,k=n%3+1;return{prompt:`An asset worth ₦${p.toLocaleString("en-NG")} depreciates by 10% yearly. Find its value after ${k} years.`,answer:p*(0.9**k),unit:"₦",working:`V=P(1−r/100)ⁿ=${p}(0.9)^${k}=₦${fmt(p*(0.9**k))}.`}}},
  {topic:"Statistics",name:"Arithmetic mean",formula:"x̄ = Σx/n",build:n=>{const a=n+2,b=n+4,c=n+6;return{prompt:`Find the mean of ${a}, ${b}, and ${c}.`,answer:(a+b+c)/3,working:`x̄=Σx/n=(${a}+${b}+${c})/3=${fmt((a+b+c)/3)}.`}}},
  {topic:"Statistics",name:"Range",formula:"Range = highest value − lowest value",build:n=>{const a=n+2,b=n+12;return{prompt:`A data set has lowest value ${a} and highest value ${b}. Find its range.`,answer:b-a,working:`Range=highest−lowest=${b}−${a}=${b-a}.`}}},
  {topic:"Probability",name:"Probability of an event",formula:"P(E) = n(E)/n(S)",build:n=>{const total=n+8,fav=n%7+1;return{prompt:`There are ${total} equally likely outcomes and ${fav} favourable outcomes. Find the probability of the event.`,answer:fav/total,working:`P(E)=n(E)/n(S)=${fav}/${total}=${fmt(fav/total)}.`}}},
  {topic:"Probability",name:"Permutations",formula:"ⁿPᵣ = n!/(n−r)!",build:n=>{const a=n%5+5,r=2;return{prompt:`In how many ways can ${r} different positions be filled from ${a} people when order matters?`,answer:a*(a-1),working:`ⁿPᵣ=n!/(n−r)!=${a}×${a-1}=${a*(a-1)}.`}}},
  {topic:"Probability",name:"Combinations",formula:"ⁿCᵣ = n!/[r!(n−r)!]",build:n=>{const a=n%6+6,r=2;return{prompt:`How many different pairs can be selected from ${a} people when order does not matter?`,answer:a*(a-1)/2,working:`ⁿCᵣ=n!/[r!(n−r)!]=${a}×${a-1}/2=${a*(a-1)/2}.`}}},
  {topic:"Calculus",name:"Differentiation of a power",formula:"d(xⁿ)/dx = nxⁿ⁻¹",build:n=>{const p=n%7+2,x=2;return{prompt:`If y = x^${p}, find dy/dx when x = 2.`,answer:p*x**(p-1),working:`dy/dx=${p}x^${p-1}; at x=2, the value is ${p}×2^${p-1}=${p*x**(p-1)}.`}}},
  {topic:"Calculus",name:"Integration of a power",formula:"∫xⁿ dx = xⁿ⁺¹/(n+1) + C",build:n=>{const p=n%6+1;return{prompt:`Find the coefficient of x^${p+1} in the integral of x^${p}.`,answer:1/(p+1),working:`∫x^${p}dx=x^${p+1}/(${p+1})+C, so the coefficient is 1/${p+1}=${fmt(1/(p+1))}.`}}},
  {topic:"Vectors",name:"Magnitude of a two-dimensional vector",formula:"|a| = √(x² + y²)",build:n=>{const x=n+3,y=n+4;return{prompt:`Find the magnitude of vector (${x}, ${y}).`,answer:Math.sqrt(x*x+y*y),working:`|a|=√(x²+y²)=√(${x*x}+${y*y})=${fmt(Math.sqrt(x*x+y*y))}.`}}},
  {topic:"Vectors",name:"Scalar product",formula:"a · b = x₁x₂ + y₁y₂",build:n=>{const a=n+1,b=n+2,c=2,d=3;return{prompt:`Find the scalar product of vectors (${a}, ${b}) and (2, 3). `,answer:a*c+b*d,working:`a·b=x₁x₂+y₁y₂=${a}×2+${b}×3=${a*c+b*d}.`}}},
  {topic:"Matrices",name:"Determinant of a 2 × 2 matrix",formula:"det(A) = ad − bc",build:n=>{const a=n+2,b=2,c=3,d=n+4;return{prompt:`Find the determinant of the matrix [[${a}, ${b}], [${c}, ${d}]].`,answer:a*d-b*c,working:`det(A)=ad−bc=${a}×${d}−${b}×${c}=${a*d-b*c}.`}}},
  {topic:"Logarithms",name:"Logarithm of a power",formula:"logₐ(xⁿ) = nlogₐx",build:n=>{const k=n%4+2;return{prompt:`If log₁₀ 2 = 0.3010, find log₁₀(2^${k}).`,answer:k*0.301,working:`log₁₀(2^${k})=${k}log₁₀2=${k}×0.3010=${fmt(k*0.301)}.`}}},
  {topic:"Variation",name:"Direct variation",formula:"y = kx",build:n=>{const k=n%7+2,x=n+3;return{prompt:`y varies directly as x. If k = ${k} and x = ${x}, find y.`,answer:k*x,working:`y=kx=${k}×${x}=${k*x}.`}}},
  {topic:"Variation",name:"Inverse variation",formula:"y = k/x",build:n=>{const k=(n%7+2)*12,x=n%5+2;return{prompt:`y varies inversely as x. If k = ${k} and x = ${x}, find y.`,answer:k/x,working:`y=k/x=${k}/${x}=${fmt(k/x)}.`}}},
  {topic:"Circle Geometry",name:"Angle at the centre and circumference",formula:"Angle at centre = 2 × angle at circumference",build:n=>{const a=n%8+10;return{prompt:`An angle at the circumference subtended by an arc is ${a}°. Find the angle at the centre subtended by the same arc.`,answer:2*a,unit:"°",working:`Angle at centre = 2 × angle at circumference = 2 × ${a}° = ${2*a}°.`}}},
  {topic:"Circle Geometry",name:"Angle in a semicircle",formula:"Angle in a semicircle = 90°",build:n=>({prompt:`A triangle is drawn in a semicircle with its diameter as one side. What is the angle opposite the diameter?`,answer:90,unit:"°",working:"The angle in a semicircle is a right angle, so it is 90°."})},
  {topic:"Polygons",name:"Sum of interior angles of a polygon",formula:"S = (n − 2) × 180°",build:n=>{const sides=n%7+3;return{prompt:`Find the sum of the interior angles of a ${sides}-sided polygon.`,answer:(sides-2)*180,unit:"°",working:`S=(n−2)×180°=(${sides}−2)×180°=${(sides-2)*180}°.`}}},
  {topic:"Polygons",name:"Each interior angle of a regular polygon",formula:"Interior angle = [(n − 2) × 180°]/n",build:n=>{const sides=n%6+3;return{prompt:`Find each interior angle of a regular ${sides}-sided polygon.`,answer:(sides-2)*180/sides,unit:"°",working:`Interior angle=[(n−2)×180°]/n=[(${sides}−2)×180°]/${sides}=${fmt((sides-2)*180/sides)}°.`}}},
  {topic:"Polygons",name:"Number of diagonals of a polygon",formula:"D = n(n − 3)/2",build:n=>{const sides=n%8+4;return{prompt:`How many diagonals does a polygon with ${sides} sides have?`,answer:sides*(sides-3)/2,working:`D=n(n−3)/2=${sides}×(${sides}−3)/2=${sides*(sides-3)/2}.`}}},
  {topic:"Indices",name:"Law of indices — multiplication",formula:"aᵐ × aⁿ = aᵐ⁺ⁿ",build:n=>{const a=n%4+2,m=n%5+1,k=n%3+2;return{prompt:`Simplify ${a}^${m} × ${a}^${k}. What is the resulting exponent?`,answer:m+k,working:`aᵐ×aⁿ=aᵐ⁺ⁿ, so ${a}^${m}×${a}^${k}=${a}^${m+k}.`}}},
  {topic:"Indices",name:"Law of indices — division",formula:"aᵐ ÷ aⁿ = aᵐ⁻ⁿ",build:n=>{const a=n%4+2,m=n%5+4,k=n%3+1;return{prompt:`Simplify ${a}^${m} ÷ ${a}^${k}. What is the resulting exponent?`,answer:m-k,working:`aᵐ÷aⁿ=aᵐ⁻ⁿ, so ${a}^${m}÷${a}^${k}=${a}^${m-k}.`}}},
  {topic:"Mensuration — Plane Shapes",name:"Perimeter of a triangle",formula:"P = a + b + c",build:n=>{const a=n+2,b=n+4,c=n+5;return{prompt:`A triangle has sides ${a} cm, ${b} cm and ${c} cm. Find its perimeter.`,answer:a+b+c,unit:"cm",working:`P=a+b+c=${a}+${b}+${c}=${a+b+c} cm.`}}},
  {topic:"Mensuration — Plane Shapes",name:"Heron's formula",formula:"A = √[s(s−a)(s−b)(s−c)]",build:n=>{const k=n%8+3,a=3*k,b=4*k,c=5*k,s=6*k;return{prompt:`A triangle has sides ${a} cm, ${b} cm and ${c} cm. Find its area using Heron's formula.`,answer:6*k*k,unit:"cm²",working:`s=(a+b+c)/2=${s}; A=√[s(s−a)(s−b)(s−c)]=√(${s}×${3*k}×${2*k}×${k})=${6*k*k} cm².`}}},
  {topic:"Trigonometry",name:"Radians to degrees",formula:"θ° = θ(rad) × 180°/π",build:n=>{const d=n%6+1;return{prompt:`Convert ${d}π/6 radians to degrees.`,answer:d*30,unit:"°",working:`θ°=θ(rad)×180°/π=(${d}π/6)×180°/π=${d*30}°.`}}},
  {topic:"Trigonometry",name:"Degrees to radians",formula:"θ(rad) = θ° × π/180°",build:n=>{const d=(n%11+1)*15;return{prompt:`Convert ${d}° to radians in terms of π.`,answer:d/180,working:`θ(rad)=θ°×π/180°=${d}π/180=${fmt(d/180)}π radians.`}}},
  {topic:"Calculus",name:"Derivative of a constant",formula:"d(c)/dx = 0",build:n=>({prompt:`Differentiate the constant function y = ${n+5}.`,answer:0,working:"The derivative of every constant with respect to x is zero."})},
  {topic:"Calculus",name:"Derivative of a sum",formula:"d(u + v)/dx = du/dx + dv/dx",build:n=>{const a=n%5+2,b=n%7+3;return{prompt:`Differentiate y = ${a}x² + ${b}x.`,answer:4*a+b,working:`dy/dx=2(${a})x+${b}; at x=2, dy/dx=${4*a+b}.`}}},
  {topic:"Calculus",name:"Definite integration of a power",formula:"∫ₐᵇ xⁿ dx = [xⁿ⁺¹/(n+1)]ₐᵇ",build:n=>{const p=n%4+1;return{prompt:`Evaluate ∫₀² x^${p} dx.`,answer:2**(p+1)/(p+1),working:`∫₀²x^${p}dx=[x^${p+1}/${p+1}]₀²=2^${p+1}/${p+1}=${fmt(2**(p+1)/(p+1))}.`}}},
  {topic:"Statistics",name:"Variance of ungrouped data",formula:"σ² = Σ(x − x̄)²/n",build:n=>{const a=n%5+1;return{prompt:`For the data ${a}, ${a+2}, ${a+4}, find the population variance.`,answer:8/3,working:`The mean is ${a+2}. The squared deviations are 4, 0 and 4; variance = 8/3 = ${fmt(8/3)}.`}}},
  {topic:"Statistics",name:"Standard deviation",formula:"σ = √variance",build:n=>({prompt:"A data set has variance 25. Find its standard deviation.",answer:5,working:"Standard deviation is the positive square root of the variance: √25 = 5."})},
  {topic:"Probability",name:"Complementary probability",formula:"P(E') = 1 − P(E)",build:n=>{const p=(n%7+1)/10;return{prompt:`The probability of event E is ${fmt(p)}. Find the probability that E does not occur.`,answer:1-p,working:`P(E')=1−P(E)=1−${fmt(p)}=${fmt(1-p)}.`}}},
  {topic:"Financial Mathematics",name:"Profit percentage",formula:"Profit % = (profit/cost price) × 100",build:n=>{const cp=(n+2)*100,profit=(n%5+1)*20;return{prompt:`An item bought for ₦${cp} is sold at a profit of ₦${profit}. Find the profit percentage.`,answer:profit/cp*100,unit:"%",working:`Profit %=profit/CP×100=${profit}/${cp}×100=${fmt(profit/cp*100)}%.`}}},
  {topic:"Financial Mathematics",name:"Discount percentage",formula:"Discount % = (discount/marked price) × 100",build:n=>{const mp=(n+5)*100,d=(n%4+1)*10;return{prompt:`An item marked ₦${mp} is discounted by ₦${d}. Find the discount percentage.`,answer:d/mp*100,unit:"%",working:`Discount %=discount/MP×100=${d}/${mp}×100=${fmt(d/mp*100)}%.`}}},
  {topic:"Coordinate Geometry",name:"Equation of a circle",formula:"(x − a)² + (y − b)² = r²",build:n=>{const r=n%7+2;return{prompt:`A circle has centre (0, 0) and radius ${r}. What is the value of r² in its equation?`,answer:r*r,working:`For a circle centred at the origin, x²+y²=r². Here r²=${r}²=${r*r}.`}}},
  {topic:"Mensuration — Solid Shapes",name:"Slant height of a right cone",formula:"l = √(r² + h²)",build:n=>{const r=3*(n%6+1),h=4*(n%6+1);return{prompt:`A right cone has radius ${r} cm and vertical height ${h} cm. Find its slant height.`,answer:5*(n%6+1),unit:"cm",working:`l=√(r²+h²)=√(${r*r}+${h*h})=${5*(n%6+1)} cm.`}}},
  {topic:"Mensuration — Solid Shapes",name:"Volume of a triangular prism",formula:"V = area of triangular cross-section × length",build:n=>{const b=n+3,h=n+2,l=n+4;return{prompt:`A triangular prism has a triangular cross-section with base ${b} cm and height ${h} cm, and length ${l} cm. Find its volume.`,answer:b*h*l/2,unit:"cm³",working:`V=½bh×l=½×${b}×${h}×${l}=${fmt(b*h*l/2)} cm³.`}}},
  {topic:"Trigonometry",name:"Tangent identity",formula:"tan θ = sin θ/cos θ",build:n=>{const s=(n%4+1)/5,c=1-s/2;return{prompt:`If sin θ = ${fmt(s)} and cos θ = ${fmt(c)}, find tan θ.`,answer:s/c,working:`tan θ=sin θ/cos θ=${fmt(s)}/${fmt(c)}=${fmt(s/c)}.`}}},
  {topic:"Algebra — Logarithms",name:"Product law of logarithms",formula:"logₐ(xy) = logₐx + logₐy",build:n=>{const a=n%5+2,b=n%4+2,la=Math.log10(a),lb=Math.log10(b);return{prompt:`If log₁₀ ${a} = ${fmt(la)} and log₁₀ ${b} = ${fmt(lb)}, find log₁₀(${a*b}) using the product law.`,answer:la+lb,working:`log₁₀(ab)=log₁₀a+log₁₀b=${fmt(la)}+${fmt(lb)}=${fmt(la+lb)}.`}}},
  {topic:"Algebra — Logarithms",name:"Change of base formula",formula:"logₐb = log_cb/log_ca",build:n=>({prompt:"Given log₁₀2 = 0.3010 and log₁₀8 = 0.9030, find log₂8.",answer:3,working:"log₂8 = log₁₀8/log₁₀2 = 0.9030/0.3010 = 3."})},
  {topic:"Matrices",name:"Inverse of a 2 × 2 matrix — determinant factor",formula:"A⁻¹ = 1/(ad−bc) [[d,−b],[−c,a]]",build:n=>{const a=n%5+2,d=n%4+3;return{prompt:`For A = [[${a}, 0], [0, ${d}]], find the determinant used in its inverse formula.`,answer:a*d,working:`det(A)=ad−bc=${a}×${d}−0=${a*d}.`}}},
  {topic:"Mensuration — Plane Shapes",name:"Area of an annulus",formula:"A = π(R² − r²)",build:n=>{const r=n+2,R=r+3;return{prompt:`A ring has outer radius ${R} cm and inner radius ${r} cm. Find its area using π = 22/7.`,answer:22/7*(R*R-r*r),unit:"cm²",working:`A=π(R²−r²)=22/7×(${R}²−${r}²)=${fmt(22/7*(R*R-r*r))} cm².`}}},
  {topic:"Mensuration — Plane Shapes",name:"Area of a regular polygon",formula:"A = ½ × perimeter × apothem",build:n=>{const p=(n+3)*6,a=n+2;return{prompt:`A regular polygon has perimeter ${p} cm and apothem ${a} cm. Find its area.`,answer:p*a/2,unit:"cm²",working:`A=½×perimeter×apothem=½×${p}×${a}=${p*a/2} cm².`}}},
  {topic:"Trigonometry",name:"Cosine double-angle identity",formula:"cos 2θ = cos²θ − sin²θ",build:n=>{const s=(n%5+1)/10,c=Math.sqrt(1-s*s);return{prompt:`If sin θ = ${fmt(s)} and θ is acute, find cos 2θ.`,answer:1-2*s*s,working:`cos 2θ=1−2sin²θ=1−2×${fmt(s*s)}=${fmt(1-2*s*s)}.`}}},
  {topic:"Algebra — Variation",name:"Joint variation",formula:"y = kxz",build:n=>{const k=n%4+2,x=n%5+2,z=n%3+3;return{prompt:`y varies jointly as x and z. If k=${k}, x=${x} and z=${z}, find y.`,answer:k*x*z,working:`y=kxz=${k}×${x}×${z}=${k*x*z}.`}}},
  {topic:"Algebra — Inequalities",name:"Linear inequality",formula:"Solve ax + b < c by isolating x",build:n=>{const a=n%5+2,b=n+1,c=a*4+b;return{prompt:`Solve ${a}x + ${b} < ${c}. What is the boundary value of x?`,answer:(c-b)/a,working:`Subtract ${b}: ${a}x<${c-b}; divide by ${a}: x<${(c-b)/a}.`}}},
  {topic:"Sequences and Series",name:"Sum to infinity of a GP",formula:"S∞ = a/(1 − r), |r| < 1",build:n=>{const a=n+2,r=0.5;return{prompt:`A convergent GP has first term ${a} and common ratio 0.5. Find its sum to infinity.`,answer:2*a,working:`S∞=a/(1−r)=${a}/(1−0.5)=${2*a}.`}}},
  {topic:"Trigonometry",name:"Complementary angles",formula:"sin(90° − θ) = cos θ",build:n=>{const a=n%8+10;return{prompt:`If cos ${a}° = 0.8, find sin(${90-a}°).`,answer:0.8,working:`sin(90°−θ)=cos θ, so sin(${90-a}°)=cos ${a}°=0.8.`}}},
];
function numericOptions(answer:number, unit="", seed=0) {
  const step = Math.max(0.1, Math.abs(answer) < 1 ? 0.1 : Math.abs(answer) < 10 ? 1 : Math.max(2, Math.round(Math.abs(answer)*0.12)));
  const candidates = [answer+step, answer-step, answer*1.5, answer/2, answer+2*step, answer-step*2, answer*2, answer+step*3];
  const values:number[]=[];
  for(const candidate of candidates){const v=round(candidate);if(Number.isFinite(v)&&!values.some(x=>Math.abs(x-v)<0.0001)&&Math.abs(v-answer)>0.0001)values.push(v);if(values.length===3)break;}
  while(values.length<3)values.push(round(answer+step*(values.length+1)));
  const all=[round(answer),...values].map(v=>fmt(v)+(unit?" "+unit:""));
  const shift=(seed*7+1)%4;
  const rotated=all.slice(shift).concat(all.slice(0,shift));
  return {options:rotated,correctIndex:rotated.indexOf(fmt(round(answer))+(unit?" "+unit:""))};
}
const questions:FormulaPracticeQuestion[]=[];
for(const family of families){
  for(let n=1;n<=20;n++){
    const built=family.build(n);
    const {options,correctIndex}=numericOptions(built.answer,built.unit,questions.length+n);
    questions.push({
      id:"FMQ-"+String(questions.length+1).padStart(4,"0"),
      topic:family.topic,
      formulaName:family.name,
      formula:family.formula,
      prompt:built.prompt,
      options,
      correctIndex,
      explanation:built.working+" Formula: "+family.formula
    });
  }
}
const recallQuestions: FormulaPracticeQuestion[] = families.map((family,index) => {
  const candidates = [...new Set(families.filter((item) => item !== family && item.formula !== family.formula).map((item) => item.formula))];
  const distractors = candidates.slice((index * 3) % Math.max(1,candidates.length)).concat(candidates).filter((value,position,array) => array.indexOf(value) === position).slice(0,3);
  const base = [family.formula,...distractors];
  while(base.length<4) base.push("None of the above");
  const shift = (index * 3 + 1) % 4;
  const options = base.slice(shift).concat(base.slice(0,shift));
  return {
    id:"FMR-"+String(index+1).padStart(3,"0"),
    topic:family.topic,
    formulaName:family.name,
    formula:family.formula,
    prompt:`Which formula is used to calculate ${family.name.toLowerCase()}?`,
    options,
    correctIndex:options.indexOf(family.formula),
    explanation:`The correct formula is ${family.formula}.`
  };
});
questions.unshift(...recallQuestions);
export const FORMULA_PRACTICE_QUESTIONS = questions;
export const FORMULA_PRACTICE_TOPICS = [...new Set(questions.map(q=>q.topic))];
export const FORMULA_PRACTICE_QUESTION_COUNT = questions.length;
if (FORMULA_PRACTICE_QUESTION_COUNT < 1000) throw new Error("The Senior Secondary formula practice bank must contain at least 1,000 questions.");
