# UE Learn: Revolutionizing Education Through Gamified Learning

## Overview

UE Learn is an innovative educational platform designed to transform the way students approach their studies. By integrating proven memory techniques and the most effective psychological principles for learning, UE Learn creates an environment where academic success becomes not just achievable, but enjoyable. Our platform empowers students with "Get A" strategies that enable them to learn twice as fast while still having ample time for extracurricular activities, social engagements, and personal well-being.

The science behind our approach is rooted in decades of cognitive psychology research. We understand that traditional learning methods often fail to engage students or optimize knowledge retention. UE Learn bridges this gap by making learning interactive, rewarding, and tailored to how the human brain naturally processes and retains information.

---

## Gamified MCQ System

At the heart of UE Learn lies our revolutionary Gamified Multiple Choice Question (MCQ) system, which transforms mundane test preparation into an exciting journey of discovery and mastery.

### Level-Based Progression

Our platform utilizes an engaging game structure where students progress through carefully designed levels, each building upon the last. Every level is strategically crafted to align with specific topics under each subject, ensuring comprehensive coverage of the curriculum. This progressive structure ensures that students don't just memorize facts but develop a deep, interconnected understanding of the subject matter.

### The "A" Guarantee

Students who successfully complete all levels are virtually guaranteed to achieve an 'A' grade in their examinations. This is not an empty promise—completing all levels means that students have demonstrated mastery by correctly answering every single question, from the first to the very last. This rigorous process ensures that students have not only memorized the material but have truly internalized the concepts and can apply them in various contexts.

### Adaptive Difficulty

The system intelligently adapts to each student's performance, offering additional practice in areas where they struggle while accelerating through topics they've already mastered. This personalized approach ensures that every student receives the exact level of challenge they need to grow, without becoming overwhelmed or bored.

---

## Who Can Benefit from UE Learn?

UE Learn is meticulously designed to cater to learners at every stage of their academic journey. Our platform is specially tailored for:

### 🎓 PhD Students
- Advanced research preparation
- Comprehensive literature review support
- Specialized topic mastery for comprehensive exams
- Publication-ready knowledge structuring

### 📚 College & University Students
- Course-specific content mastery
- Exam preparation and test anxiety reduction
- Time-efficient study strategies
- Balanced academic-life integration

### 🏫 Basic/Primary Grade Students
- Foundational concept building
- Engaging, age-appropriate content delivery
- Early development of effective study habits
- Confidence building through gamified success

---

## Supporting Educators and Lecturers

UE Learn is not just for students—it's a powerful tool for educators as well. Our platform assists lecturers in several crucial ways:

### Streamlined MCQ Creation
- **Automated Question Generation**: Our intelligent system can generate high-quality multiple-choice questions based on lecture notes and textbook content.
- **Question Bank Management**: Easily organize, categorize, and retrieve questions for different topics and difficulty levels.
- **Quality Assurance**: Built-in validation ensures that questions are clear, accurate, and pedagogically sound.

### Performance Analytics
- Detailed insights into class-wide performance patterns
- Identification of common misconceptions and problem areas
- Data-driven teaching adjustments for improved outcomes
- Individual student progress tracking

### Time-Saving Efficiency
- Automated grading and feedback delivery
- Reduced administrative burden on faculty
- More time for meaningful student interactions and mentorship

---

## About Unity Elites

Unity Elites is the visionary organization behind UE Learn, committed to advancing education through technology. Our mission is to democratize access to high-quality learning tools and create a global community of empowered, confident learners.

### Our Philosophy

We believe that every student has the potential for academic excellence. The key lies in providing the right tools, strategies, and support systems. Unity Elites combines educational expertise with cutting-edge technology to create solutions that work in the real world—not just in theory.

### Our Commitment

- **Accessibility**: Making premium learning tools available to students regardless of their background or location.
- **Innovation**: Continuously refining our platforms based on the latest educational research and user feedback.
- **Excellence**: Maintaining the highest standards in content quality, user experience, and educational effectiveness.

### Get Started Today

Visit our platform to begin your journey toward academic excellence:

**🌐 UE Learn Platform**: [https://uelearn.unityelites.com](https://uelearn.unityelites.com)

**🏢 Unity Elites**: [https://unityelites.com](https://unityelites.com)

---

## Join the Learning Revolution

UE Learn represents more than just another study tool—it's a paradigm shift in how we approach education. By combining psychological principles, gamification, and intelligent technology, we've created a platform that doesn't just help students pass exams but truly master their subjects.

Whether you're a PhD candidate preparing for your comprehensive exams, a university student striving for that elusive 'A', a primary school student building foundational skills, or an educator looking to enhance your teaching effectiveness, UE Learn has something to offer you.

**Start your journey to academic excellence today. With UE Learn, success is not just possible—it's inevitable.**

---

*"Education is not the filling of a pail, but the lighting of a fire." — William Butler Yeats*

---

**Contact Information**  
For inquiries, support, or partnership opportunities, please reach out through our website at [https://unityelites.com/contact](https://unityelites.com/contact).

---

## For developers

```bash
npm install
npm run dev      # local
npm run build    # production files in dist/
```

| Setting (`.env.development`, `.env.production`) | |
|---|---|
| `VITE_BACKEND_API_ENDPOINT` | The Django backend |
| `VITE_AI_API_BASE_URL` | The AI service, used only to list models and download papers |
| `VITE_GOOGLE_CLIENT_ID` | Google sign-in |

**Smart Search** (live web + AI + past papers in one request) has its own guide:
[SMART_SEARCH_README.md](./SMART_SEARCH_README.md).

### Other endpoints added at the same time

All under `{VITE_BACKEND_API_ENDPOINT}/api/v1`. The backend's README has the details.

| Endpoint | For | Used by |
|---|---|---|
| `GET /pricing` | Every price and top-up rule. Don't type prices into screens; use `usePricing()`. | `src/lib/pricing.js` |
| `POST /user/credits/checkout` | Pay for a pack, **any amount** (`amountGhs`) or a number of `credits` | `src/lib/payments.js` |
| `PUT /user/credits` | Turn a finished payment into credits. Wait and retry on `PAYMENT_PENDING`. | `src/lib/payments.js` |
| `GET /user/credits/purchases?status=PENDING` | Payments that were started but not claimed | `src/menu/Payment.jsx` |
| `POST /ai/assist` | Tutor, chat, podcast script, revision notes. One price for any length. | `src/lib/aiConversation.js` |
| `POST /ai/image/generate`, `POST /ai/video/generate` | Now also take `style`, `aspectRatio` and `enhance` | `src/lib/mediaGenerator.js` |

### Links into the app

| Link | Opens |
|---|---|
| `/dashboard/search?q=osmosis&focus=explain` | Smart Search, filled in but not run |
| `/dashboard/search?id=35` | A saved search |
| `/payment?amount=120` or `/payment?credits=1000` | Payment, with the amount filled in |

### Things to know

- Show AI text only through `renderMarkdown()` in `src/lib/safeHtml.js` (or the
  `Md` component). It removes scripts and other unsafe HTML.
- The promo countdown on the payment page shows only while `PROMO_ENDS` in
  `src/menu/Payment.jsx` is in the future. The last date has passed, so set a new
  one to bring it back.
- Smart Search sends the student's search text to SerpAPI and Google. Mention this
  in the privacy policy (`/policy_and_terms`).
