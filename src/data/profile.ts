// Single source of truth for the overview page. Edit here, not in the page.
// Intentionally NOT published: phone number, student ID, per-course grades.

export const profile = {
  name: "Freeman Tse",
  handle: "freeman",
  brand: "freeman::deep",
  location: "Hong Kong",
  role: "CS + AI + Finance student at HKUST · software engineer",
  tagline:
    "I build full-stack systems where software meets finance and I like to dive deep on both.",
  email: "szeboktse@gmail.com",
  links: {
    linkedin: "https://www.linkedin.com/in/freeman-tse/",
    github: "https://github.com/freemantse",
  },
};

export const education = {
  school: "The Hong Kong University of Science and Technology",
  program: "Dual Degree Program in Technology & Management",
  degrees: [
    "BEng in Computer Science, Extended Major in Artificial Intelligence",
    "BBA in Finance",
  ],
  period: "2024 – 2029 (expected)",
  cga: "3.82",
  notes: ["Dean's List", "Innovation and Technology Scholarship 2026", "HKIE Scholarship", "AIA Scholarship"],
  coursework: [
    "Design & Analysis of Algorithms",
    "OOP & Data Structures",
    "Intro to AI",
    "Computer Organization",
    "Operating Systems",
    "Computer Networks",
    "Linear Algebra",
    "Applied Statistics",
    "Financial Management",
    "Intermediate Investments",
  ],
};

export type Experience = {
  role: string;
  org: string;
  team?: string;
  period: string;
  place: string;
  points: string[];
  tags: string[];
};

export const experience: Experience[] = [
  {
    role: "Software Engineer Intern",
    org: "Joywin International Limited",
    period: "Jun 2026 – Aug 2026",
    place: "Hong Kong",
    points: [
      "Built a full-stack credit early-warning system turning SEC filings into auditable credit ratios and LLM risk flags.",
      "Developed a credit-migration ML pipeline forecasting 12-month downgrade and distress, walk-forward validated on ~1,645 issuers.",
      "Engineered 3 point-in-time backtesting engines for US and China markets on FRED, WIND and LSEG data.",
    ],
    tags: ["Python", "FastAPI", "Supabase", "Vercel", "ML", "LLM"],
  },
  {
    role: "Buy-Side Investment Analyst Intern",
    org: "HKUST Office of Knowledge Transfer",
    team: "Investment Team",
    period: "Sep 2025 – Jan 2026",
    place: "Hong Kong",
    points: [
      "Analyzed 10+ direct and fund-of-funds VC opportunities, running due diligence on start-up deal flow.",
      "Drafted 4+ investment committee memos.",
    ],
    tags: ["Venture Capital", "Due Diligence"],
  },
  {
    role: "AI Software Engineer Intern",
    org: "GF Lab International Limited",
    period: "Apr 2025 – Aug 2025",
    place: "Hong Kong",
    points: [
      "Led frontend development of 10+ pages for AI health & wellness web apps, reaching 100+ beta users.",
      "Cross-platform testing and debugging of web and AI 3D-motion-tracking prototypes.",
    ],
    tags: ["React", "Next.js", "TypeScript"],
  },
];

export type Achievement = { title: string; result: string; org: string; period: string; detail: string };

export const achievements: Achievement[] = [
  {
    title: "J.P. Morgan Business Administration Paper 2024",
    result: "1st Runner-up",
    org: "Hong Kong Federation of Business Students",
    period: "Nov 2024 – Feb 2025",
    detail: "2nd of ~100 teams with an AI strategy for AIA Group, backed by financial analysis, 50+ policyholder surveys and interviews with AIA leadership.",
  },
  {
    title: "Cathay Hackathon 2024",
    result: "Semi-Finalist",
    org: "Cathay Pacific",
    period: "Oct – Nov 2024",
    detail: "Team EcoBite: a computer-vision system that analyses finished meal trays to track consumption and the biofuel potential of leftovers.",
  },
  {
    title: "GenAI Hackathon for the SDGs 2024",
    result: "Finalist",
    org: "Hong Kong Public Universities Alliance",
    period: "Sep – Oct 2024",
    detail: "Team SilverTech.io: AI-driven user segmentation to improve social media content for the elderly.",
  },
];

export const skills: { group: string; items: string[] }[] = [
  { group: "languages", items: ["Python", "TypeScript", "JavaScript", "C++", "SQL"] },
  { group: "ml / data", items: ["NumPy", "Pandas", "scikit-learn"] },
  { group: "web / infra", items: ["React", "Next.js", "Astro", "FastAPI", "Supabase", "PostgreSQL", "Vercel", "Cloudflare", "Git"] },
  { group: "spoken", items: ["English", "Cantonese", "Mandarin"] },
];
