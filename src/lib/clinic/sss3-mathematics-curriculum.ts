/**
 * Canonical SSS3 Academic Lessons curriculum.
 *
 * The six NERDC/WAEC sections and their 41 topics/subtopics are transcribed
 * from the curriculum supplied by the Director. The five foundational topics
 * retain only subtopics explicitly supplied by the Director; no curriculum
 * content is invented here.
 */
export type Sss3CurriculumTopic = {
  number: number;
  title: string;
  subtopics: readonly string[];
};

export type Sss3CurriculumSection = {
  number: number;
  title: string;
  background: "white" | "black";
  topics: readonly Sss3CurriculumTopic[];
};

const topic = (number: number, title: string, ...subtopics: string[]): Sss3CurriculumTopic => ({
  number,
  title,
  subtopics,
});

export const SSS3_MATHEMATICS_CURRICULUM: readonly Sss3CurriculumSection[] = [
  {
    number: 1,
    title: "Introduction to Algebraic Expressions (The Most Important and Inevitable Topic That Cuts Across All Topics)",
    background: "white",
    topics: [
      topic(1, "Introduction to Algebraic Expressions", "Definition of Terminologies"),
      topic(2, "Fraction"),
      topic(3, "LCM"),
      topic(4, "HCF"),
      topic(5, "BODMAS"),
    ],
  },
  {
    number: 2,
    title: "Algebra",
    background: "black",
    topics: [
      topic(1, "Quadratic Equations", "Factorisation", "Completion of the square", "Quadratic formula"),
      topic(2, "Simultaneous Linear and Quadratic Equations", "Substitution method", "Graphical interpretation of intersections"),
      topic(3, "Linear Inequalities", "One-variable linear inequalities", "Two-variable linear inequalities and solution regions"),
      topic(4, "Logarithms", "Laws of logarithms", "Change of base"),
      topic(5, "Surds", "Simplification of surds", "Rationalisation of denominators"),
      topic(6, "Variation", "Direct variation", "Inverse variation", "Joint and partial variation"),
      topic(7, "Binomial Theorem", "Binomial expansion for positive integers", "Finding specific terms and coefficients"),
      topic(8, "Sequences and Series", "Arithmetic progression (AP)", "Geometric progression (GP)", "Sum to infinity of a geometric series"),
      topic(9, "Permutations and Combinations", "Fundamental counting principle and factorials", "Permutations (arrangements)", "Combinations (selections)"),
    ],
  },
  {
    number: 3,
    title: "Trigonometry",
    background: "white",
    topics: [
      topic(1, "Trigonometric Ratios", "Sine, cosine, and tangent", "Reciprocal ratios (cosecant, secant, cotangent)"),
      topic(2, "Trigonometric Rules in Right-Angled Triangles", "Applying sine, cosine, and tangent rules in triangles", "Angles of elevation and depression"),
      topic(3, "Sine and Cosine Rules for Any Triangle", "Sine rule (including the ambiguous case)", "Cosine rule"),
      topic(4, "Area of a Triangle Using Trigonometry", "Formula A = 1/2 ab sin C", "Finding unknown sides or angles from area"),
      topic(5, "Circular Measure and Radian", "Degree-to-radian and radian-to-degree conversions", "Radian applications in circles"),
      topic(6, "Trigonometric Graphs", "Sine wave (y = sin x)", "Cosine wave (y = cos x)", "Tangent wave (y = tan x)"),
      topic(7, "Solution of Trigonometric Equations", "Solving basic trigonometric equations within given intervals", "Using trigonometric identities to solve equations"),
      topic(8, "Bearings and Distances", "Three-figure bearings and compass bearings", "Distance and bearing problems using sine and cosine rules"),
    ],
  },
  {
    number: 4,
    title: "Geometry and Mensuration",
    background: "black",
    topics: [
      topic(1, "Congruence and Similarity of Triangles", "Conditions for congruent triangles (SSS, SAS, ASA, RHS)", "Properties of similar triangles and scale factors"),
      topic(2, "Properties of Circles (Circle Theorems)", "Tangent properties", "Chord properties", "Angle in a semicircle and cyclic quadrilaterals"),
      topic(3, "Locus of Points", "Locus equidistant from a fixed point or two fixed points", "Locus equidistant from intersecting or parallel lines"),
      topic(4, "Geometric Construction", "Ruler and compass constructions (angles, bisectors, perpendiculars)", "Constructing triangles and quadrilaterals"),
      topic(5, "Mensuration of Plane Figures", "Triangle and rectangle", "Parallelogram and trapezium", "Circle and sector"),
      topic(6, "Mensuration of Solids", "Cube and cuboid", "Cylinder and cone", "Pyramid and sphere"),
      topic(7, "Volume and Surface Area of Frustum and Composite Solids", "Frustum of a cone and frustum of a pyramid", "Composite 3D solids"),
      topic(8, "Arc Length and Area of Sector", "Length of an arc", "Area of a sector and segment"),
    ],
  },
  {
    number: 5,
    title: "Statistics and Probability",
    background: "white",
    topics: [
      topic(1, "Frequency Tables and Diagrams", "Grouped and ungrouped frequency tables", "Bar charts, histograms, and frequency polygons"),
      topic(2, "Measures of Central Tendency and Dispersion (Basic)", "Mean, median, and mode", "Range"),
      topic(3, "Standard Deviation", "Variance and standard deviation for ungrouped data", "Variance and standard deviation for grouped data"),
      topic(4, "Probability", "Addition rule (mutually exclusive and non-mutually exclusive events)", "Multiplication rule (independent and dependent events)"),
      topic(5, "Expected Value", "Discrete probability distributions", "Calculating mathematical expectation"),
      topic(6, "Data Interpretation and Analysis", "Reading and comparing statistical charts and tables", "Drawing conclusions from statistical summaries"),
    ],
  },
  {
    number: 6,
    title: "Calculus — A-Level / Advanced Level",
    background: "black",
    topics: [
      topic(1, "Differentiation", "Basic rules of differentiation (power rule, constants, sums)", "Product rule and quotient rule", "Chain rule (function of a function)"),
      topic(2, "Applications of Differentiation", "Maxima and minima (stationary points)", "Equations of tangents and normals"),
      topic(3, "Integration", "Basic rules of integration", "Indefinite integrals", "Definite integrals"),
      topic(4, "Applications of Integration", "Area under curves", "Volume of solids of revolution"),
      topic(5, "Simple Differential Equations", "First-order differential equations (separation of variables)", "General and particular solutions"),
    ],
  },
  {
    number: 7,
    title: "Additional Topics — WAEC Extension",
    background: "white",
    topics: [
      topic(1, "Matrices", "Matrix addition, subtraction, and multiplication", "Determinant of a matrix", "Inverse of a 2 x 2 matrix"),
      topic(2, "Vectors", "2D vectors (magnitude, direction, operations)", "3D vectors (unit vectors, dot product)"),
      topic(3, "Complex Numbers", "Addition, subtraction, and multiplication", "Polar form and modulus-argument representation"),
      topic(4, "Linear Programming", "Formulating linear constraints and objective functions", "Graphical optimization (feasible region and corner points)"),
      topic(5, "Mathematical Induction", "Base case verification", "Inductive step and proofs for series and divisibility"),
    ],
  },
] as const;

export const SSS3_MATHEMATICS_TOPIC_COUNT = SSS3_MATHEMATICS_CURRICULUM
  .reduce((total, section) => total + section.topics.length, 0);

export const SSS3_MATHEMATICS_ORIGINAL_TOPIC_COUNT = SSS3_MATHEMATICS_CURRICULUM
  .slice(1)
  .reduce((total, section) => total + section.topics.length, 0);
