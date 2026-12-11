import { computeSkillLevel, defaultSkills, SKILL_LIST } from "../../lib/skills";
import { validateProfileBody } from "../../lib/profile";

const ok = (b: boolean) => (b ? "PASS" : "FAIL");

console.log(ok(SKILL_LIST.length === 15), "15 skills listed");
console.log(ok(computeSkillLevel(defaultSkills()) === "beginner"), "all-ones -> beginner");
console.log(
  ok(
    computeSkillLevel({
      ...defaultSkills(),
      JavaScript: 4,
      React: 3,
      "Node.js": 3,
      SQL: 3,
      Git: 3,
      Python: 2,
    }) === "intermediate"
  ),
  "web student -> intermediate (not dragged down by unrated skills)"
);
console.log(
  ok(
    computeSkillLevel({
      ...defaultSkills(),
      JavaScript: 5,
      React: 5,
      "Node.js": 4,
      SQL: 4,
      Git: 4,
      Python: 4,
    }) === "advanced"
  ),
  "strong top skills -> advanced"
);

const body = (o: object = {}) => ({
  full_name: "  Asha Rao ",
  branch: " CSE ",
  year: 3,
  skill_level: "advanced",
  skills: defaultSkills(),
  hours_per_week: 6,
  team_size: 2,
  ...o,
});

const v = validateProfileBody(body(), "student");
console.log(
  ok(v.ok && v.data.full_name === "Asha Rao" && v.data.branch === "CSE" && v.data.skill_level === "beginner"),
  "student: trims text and recomputes level (client said advanced, server says beginner)"
);
console.log(ok(!validateProfileBody(body({ full_name: "A" }), "student").ok), "short name rejected");
console.log(ok(!validateProfileBody(body({ hours_per_week: 0 }), "student").ok), "0 hours rejected");
console.log(ok(!validateProfileBody(body({ team_size: 11 }), "student").ok), "team of 11 rejected");
console.log(ok(!validateProfileBody(body({ skills: { React: 9 } }), "student").ok), "rating 9 rejected");
console.log(
  ok(!validateProfileBody(body({ skills: { React: 3 } }), "student").ok),
  "student with fewer than 5 skills rejected"
);
console.log(
  ok(validateProfileBody(body({ skills: {}, skill_level: null }), "faculty").ok),
  "faculty may have no skills"
);
console.log(ok(!validateProfileBody("nonsense", "student").ok), "non-object body rejected");
