import type {
  Role,
  Advert,
  Assignment,
  AssocPost,
  BannerSlide,
  MotivationMessage,
  ChatMessage,
  Film,
  LessonTopic,
  Person,
  Poll,
  Question,
  Choice,
  Level,
} from "./types";

export const PIN = {
  amara: "3971e6371d4d30cfdebe65c50e27de0146faf4c60e099ba8c5bd4750abc76e83",
  chinedu: "f59a44ca7fba32811d53603ac933988edde30a6654a2d2dcdd8ab2ea72501e7f",
  bello: "d5441f5d4d9ee1d88e8911bb605dc23513362c9c3c7fd67631477511ee38f2d8",
  ifeoma: "a0e03fd5cd4f64caab3c0d3314b83f3ad9eb829a510c17ac3502acecdb2528df",
};

function avatar(letter: string, bg: string) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 80 80'><rect width='80' height='80' rx='40' fill='${bg}'/><text x='40' y='52' text-anchor='middle' font-size='34' font-family='Georgia' fill='#f4f7f2'>${letter}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const day = 1_700_000_000_000;

export function seedPeople(): Person[] {
  return [
    {
      id: "MCS 01",
      role: "student",
      subAdmin: null,
      fullName: "Amara Okonkwo",
      phone: "08031234501",
      email: "amara@mats.clinic",
      gender: "Female",
      age: 14,
      level: 2,
      pinHash: PIN.amara,
      photo: avatar("A", "#0c2461"),
      photoStage: "cache",
      photoNote: "Held on this device until a Drive vault is linked.",
      points: 1280,
      coins: 46,
      graduatedYear: null,
      wardId: null,
      createdAt: day,
      state: "Lagos",
      country: "Nigeria",
    },
    {
      id: "MCT 01",
      role: "teacher",
      subAdmin: "evaluator",
      fullName: "Chinedu Adeyemi",
      phone: "08031234502",
      email: "chinedu@mats.clinic",
      gender: "Male",
      age: 34,
      level: 3,
      pinHash: PIN.chinedu,
      photo: avatar("C", "#1f8f3a"),
      photoStage: "cache",
      photoNote: "Held on this device until a Drive vault is linked.",
      points: 860,
      coins: 12,
      graduatedYear: null,
      wardId: null,
      createdAt: day,
      state: "Lagos",
      country: "Nigeria",
    },
    {
      id: "MCP 01",
      role: "parent",
      subAdmin: null,
      fullName: "Mrs. Halima Bello",
      phone: "08031234503",
      email: "halima@mats.clinic",
      gender: "Female",
      age: 41,
      level: 2,
      pinHash: PIN.bello,
      photo: avatar("H", "#0c2461"),
      photoStage: "cache",
      photoNote: "Held on this device until a Drive vault is linked.",
      points: 40,
      coins: 20,
      graduatedYear: null,
      wardId: "MCS 01",
      createdAt: day,
      state: "Kano",
      country: "Nigeria",
    },
    {
      id: "MCA 01",
      role: "lead",
      subAdmin: null,
      fullName: "Dr. Ifeoma Nwosu",
      phone: "08031234504",
      email: "ifeoma@mats.clinic",
      gender: "Female",
      age: 45,
      level: 3,
      pinHash: PIN.ifeoma,
      photo: avatar("I", "#1f8f3a"),
      photoStage: "cache",
      photoNote: "Lead admin portrait. Transfer when Drive vaults are pasted.",
      points: 2100,
      coins: 80,
      graduatedYear: null,
      wardId: null,
      createdAt: day,
      state: "Enugu",
      country: "Nigeria",
    },
  ];
}

let qn = 0;
function q(
  level: Level,
  topic: string,
  prompt: string,
  options: [string, string, string, string, string],
  correct: Choice,
  explanation: string,
): Question {
  qn += 1;
  return {
    id: `q${String(qn).padStart(2, "0")}`,
    level,
    topic,
    prompt,
    options,
    correct,
    explanation,
    youtubeId: "",
  };
}

export function seedQuestions(): Question[] {
  return [
    q(1, "Number", "48 + 27 equals", ["65", "75", "85", "74", "77"], "B", "48 + 20 = 68, and 68 + 7 = 75."),
    q(1, "Number", "Half of 18 is", ["6", "8", "9", "12", "36"], "C", "18 ÷ 2 = 9."),
    q(1, "Shape", "How many sides has a triangle?", ["2", "3", "4", "5", "6"], "B", "A triangle is a three-sided polygon."),
    q(1, "Number", "7 × 6 equals", ["36", "42", "48", "56", "13"], "B", "7 × 6 = 42."),
    q(1, "Number", "Which is the largest?", ["0.5", "0.45", "0.09", "0.499", "0.05"], "A", "0.5 is five tenths, larger than the rest."),
    q(1, "Number", "100 − 37 equals", ["63", "73", "67", "53", "77"], "A", "100 − 30 = 70, then 70 − 7 = 63."),
    q(1, "Measure", "Perimeter of a square with side 5 cm", ["10 cm", "15 cm", "20 cm", "25 cm", "5 cm"], "C", "Four equal sides: 5 × 4 = 20 cm."),
    q(1, "Fraction", "3/4 of 12 is", ["3", "6", "8", "9", "16"], "D", "1/4 of 12 is 3, so 3/4 is 9."),
    q(1, "Time", "Half past 2 is written", ["2:15", "2:30", "2:45", "3:30", "1:30"], "B", "Half past means 30 minutes after the hour."),
    q(1, "Number", "2 dozen equals", ["12", "20", "24", "48", "10"], "C", "A dozen is 12, so two dozens are 24."),
    q(2, "Algebra", "If 2x + 3 = 11, x equals", ["3", "4", "5", "7", "8"], "B", "2x = 8, so x = 4."),
    q(2, "Percent", "15% of 200 is", ["15", "20", "30", "35", "150"], "C", "10% is 20 and 5% is 10, together 30."),
    q(2, "Geometry", "Angles in a triangle sum to", ["90°", "120°", "180°", "270°", "360°"], "C", "The interior angles of any triangle sum to 180°."),
    q(2, "Ratio", "Share 25 in the ratio 2 : 3. The smaller share is", ["5", "8", "10", "15", "20"], "C", "5 parts in all. One part is 5, so two parts are 10."),
    q(2, "Integer", "−8 + 5 equals", ["−13", "−3", "3", "13", "−2"], "B", "Start at −8 and move 5 toward zero: −3."),
    q(2, "Number", "3² + 4² equals", ["7", "12", "14", "25", "49"], "D", "9 + 16 = 25."),
    q(2, "Interest", "Simple interest on 1000 at 10% for 2 years", ["10", "20", "100", "200", "1200"], "D", "1000 × 0.10 × 2 = 200."),
    q(2, "Data", "The mean of 4, 8 and 6 is", ["4", "6", "8", "18", "9"], "B", "(4 + 8 + 6) ÷ 3 = 6."),
    q(2, "Pattern", "Next term: 2, 5, 8, 11, …", ["12", "13", "14", "15", "22"], "C", "The pattern adds 3 each time."),
    q(2, "Percent", "3/5 as a percentage is", ["30%", "35%", "53%", "60%", "75%"], "D", "3/5 = 0.6 = 60%."),
    q(3, "Algebra", "Roots of x² − 5x + 6 = 0", ["1 and 6", "2 and 3", "−2 and −3", "5 and 6", "1 and 5"], "B", "Factors are (x − 2)(x − 3)."),
    q(3, "Trig", "sin 30° equals", ["0", "1/2", "√2/2", "√3/2", "1"], "B", "sin 30° is the standard value 1/2."),
    q(3, "Calculus", "Derivative of x² is", ["x", "2x", "x²", "2", "2x²"], "B", "Power rule: bring down 2 and reduce the power."),
    q(3, "Log", "log₁₀ 1000 equals", ["2", "3", "10", "100", "1000"], "B", "10³ = 1000, so the log is 3."),
    q(3, "Chance", "Two heads in a row with a fair coin", ["1/2", "1/3", "1/4", "1/6", "3/4"], "C", "1/2 × 1/2 = 1/4."),
    q(3, "Graph", "Slope through (0, 1) and (2, 5)", ["1", "2", "3", "4", "5"], "B", "(5 − 1) / (2 − 0) = 2."),
    q(3, "Geometry", "Sum of interior angles of a hexagon", ["360°", "540°", "720°", "900°", "180°"], "C", "(6 − 2) × 180° = 720°."),
    q(3, "Algebra", "If y = 3x − 2, y when x = 4 is", ["6", "8", "10", "12", "14"], "C", "3 × 4 − 2 = 10."),
    q(3, "Chance", "5C2 equals", ["5", "8", "10", "20", "25"], "C", "5 × 4 / 2 = 10."),
    q(3, "Algebra", "Discriminant of x² + 2x + 1", ["−4", "−1", "0", "1", "4"], "C", "b² − 4ac = 4 − 4 = 0, a repeated root."),
  ];
}

export function seedLessonTopics(): LessonTopic[] {
  return [
    {
      id: "t-num",
      level: 1,
      name: "Number",
      acronym: "NUM",
      subs: [{ id: "s-add", name: "Addition", acronym: "ADD", introYoutube: "6Vw9rgcykcA" }],
    },
    {
      id: "t-alg",
      level: 2,
      name: "Algebra",
      acronym: "ALG",
      subs: [{ id: "s-eq", name: "Simple equations", acronym: "EQ", introYoutube: "" }],
    },
    {
      id: "t-se",
      level: 3,
      name: "Simultaneous equations",
      acronym: "SE",
      subs: [
        { id: "s-sm", name: "Substitution method", acronym: "SM", introYoutube: "" },
        { id: "s-em", name: "Elimination method", acronym: "EM", introYoutube: "" },
      ],
    },
  ];
}

export function seedFilms(): Film[] {
  return [
    { id: "xQSTwehQdCc", title: "Relative frequency tables", level: 3 },
    { id: "OnnWywg0q3Y", title: "Discrete and continuous variables", level: 3 },
    { id: "Voyi0ooIZ5w", title: "Probability of complements", level: 3 },
    { id: "YLVuW5U5_1k", title: "Probability as long-run frequency", level: 2 },
    { id: "ZU7lZAaNgVA", title: "Sampling with and without replacement", level: 3 },
    { id: "apc8jmzOqzE", title: "Identifying a census", level: 2 },
  ];
}

export function seedMotivations(): MotivationMessage[] {
  return [
    { id: "mot1", text: "Every question you understand is progress. Keep practising, stay curious, and give yourself time to improve.", active: true },
    { id: "mot2", text: "Mistakes are part of learning. Review your working, learn from each attempt, and try again.", active: true },
    { id: "mot3", text: "Your effort today builds the confidence you will use tomorrow. Keep going.", active: true },
  ];
}

export function seedBanners(): BannerSlide[] {
  return [
    {
      id: "b1",
      title: "Clinic film hour",
      subtitle: "A short lesson from the linked channel, then the banner moves on.",
      youtubeId: "xQSTwehQdCc",
      seconds: 6,
    },
    {
      id: "b2",
      title: "Chance, said plainly",
      subtitle: "Complements — useful before a national paper.",
      youtubeId: "Voyi0ooIZ5w",
      seconds: 6,
    },
    {
      id: "b3",
      title: "Data that behaves",
      subtitle: "Discrete or continuous? Sort the variable before you calculate.",
      youtubeId: "OnnWywg0q3Y",
      seconds: 6,
    },
  ];
}

export function seedAssignments(): Assignment[] {
  return [
    {
      id: "a1",
      level: 2,
      title: "Ratio on the market stall",
      prompt: "A trader mixes rice and beans in the ratio 2 : 3. She has 25 kg in all. How many kilograms of rice? Show the working in two lines.",
      due: "Friday",
    },
    {
      id: "a2",
      level: 3,
      title: "A quadratic with a story",
      prompt: "A rectangle has area 6 and perimeter 10. Form a quadratic and state the side lengths.",
      due: "Monday",
    },
    {
      id: "a3",
      level: 1,
      title: "The dozen problem",
      prompt: "A class needs 2 dozen pencils. Boxes hold 8. How many boxes should they buy?",
      due: "Thursday",
    },
  ];
}

export function seedMessages(): ChatMessage[] {
  return [
    {
      id: "m1",
      roomId: "room-2",
      userId: "MCT 01",
      text: "Level 2 floor is open. Bring one question you almost got right yesterday.",
      at: day + 86_000_000,
    },
    {
      id: "m2",
      roomId: "room-2",
      userId: "MCS 01",
      text: "I keep swapping the shares in a 2 : 3 ratio. The smaller part is not always the first number, is it?",
      at: day + 90_000_000,
    },
    {
      id: "m3",
      roomId: "room-all",
      userId: "MCA 01",
      text: "August is graduation month. This November the register stays as it is until the lead opens the window.",
      at: day + 95_000_000,
    },
  ];
}

export function seedPolls(): Poll[] {
  return [
    {
      id: "p1",
      roomId: "room-2",
      question: "What is your opinion of this week's ratio drill?",
      options: ["Too light", "Just right", "Needs another example", "Too heavy for Level 2"],
      votes: { "MCS 01": 2 },
      by: "MCA 01",
      at: day + 96_000_000,
    },
  ];
}

export function seedAdverts(): Advert[] {
  return [
    {
      id: "ad1",
      sponsor: "Harbour Stationery",
      message: "Graph books for Level 2, booked through the clinic desk.",
      days: 7,
      priority: 2,
      status: "live",
      paidCoins: 30,
    },
  ];
}

export function seedPosts(): AssocPost[] {
  return [
    {
      id: "ap1",
      assocId: "pta",
      userId: "MCP 01",
      text: "PTA asks that national-stage evenings stay inside one hour.",
      at: day + 80_000_000,
    },
    {
      id: "ap2",
      assocId: "teacher",
      userId: "MCT 01",
      text: "Teacher association: bring one worked solution to Friday's studio.",
      at: day + 81_000_000,
    },
  ];
}

export const ROOMS = [
  { id: "room-1", level: 1 as Level | "all", title: "Level 1 floor" },
  { id: "room-2", level: 2 as Level | "all", title: "Level 2 floor" },
  { id: "room-3", level: 3 as Level | "all", title: "Level 3 floor" },
  { id: "room-all", level: "all" as const, title: "Whole clinic" },
];

export function canAccessAssociation(role: Role, assocId: string, isSubAdmin = false) {
  if (role === "lead" || isSubAdmin) return true;
  const allowed: Record<Exclude<Role, "lead">, string[]> = {
    student: ["student", "student-teacher"],
    parent: ["parent", "pta"],
    teacher: ["teacher", "student-teacher", "pta"],
  };
  return allowed[role].includes(assocId);
}

export const ASSOCS = [
  { id: "student", title: "Student Association", line: "A student-only space for learning, participation, and shared concerns." },
  { id: "parent", title: "Parent Association", line: "Households comparing how the clinic treats their wards." },
  { id: "teacher", title: "Teacher Association", line: "Studio notes, treatment of topics, and job boards." },
  { id: "student-teacher", title: "Student–Teacher Association", line: "Where a class and a teacher share one board." },
  { id: "pta", title: "Parent–Teacher Association", line: "PTA business: time, care, and the national calendar." },
];
