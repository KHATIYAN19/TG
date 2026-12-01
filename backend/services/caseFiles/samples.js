/* Example cases an admin can add as drafts to see how the pages look. All made up. */
export const SAMPLE_CASES = [
  {
    "slug": "last-toast-at-hillview",
    "caseNumber": "TT-001",
    "level": 2,
    "title": "The Last Toast at Hillview",
    "tagline": "Seven friends raised a glass. Six put it down again.",
    "place": "Mussoorie",
    "year": "2018",
    "levelName": "Beginner",
    "players": "2–5",
    "duration": "60–90 min",
    "age": "14+",
    "tone": "#8c2f28",
    "story": [
      "A college batch meets again after ten years at a rented hill cottage. At midnight, the host, Rohan Bedi, proposes a toast to old secrets. By sunrise he is found in the locked study, his glass still half full.",
      "The road was shut by a landslide. Nobody came in and nobody left. One of the six people who drank with him knows exactly what happened."
    ],
    "victim": {
      "name": "Rohan Bedi",
      "detail": "32, hotel consultant and the host of the reunion"
    },
    "suspects": [
      {
        "name": "Meera Sethi",
        "role": "Old flame",
        "note": "Says she was asleep by 11. Her phone was not."
      },
      {
        "name": "Kabir Anand",
        "role": "Business partner",
        "note": "Owed Rohan a large sum, due that week."
      },
      {
        "name": "Tanya Roy",
        "role": "Doctor",
        "note": "Was the first to declare him dead."
      },
      {
        "name": "Imran Qureshi",
        "role": "Photographer",
        "note": "One roll of film is missing from his bag."
      },
      {
        "name": "Neel Varma",
        "role": "Novelist",
        "note": "His new plot sounds a lot like that night."
      },
      {
        "name": "Sana Dsouza",
        "role": "Caretaker's niece",
        "note": "Held the only spare key to the study."
      }
    ],
    "objectives": [
      "Work out how the study was locked",
      "Break the false alibi",
      "Name the killer and the motive"
    ],
    "exhibit": {
      "label": "Exhibit A",
      "title": "Note found under a coaster",
      "lines": [
        "R —",
        "I did what you asked. The study, after the toast.",
        "Bring the envelope. Do not tell K.",
        "(unsigned, torn along the left edge)"
      ]
    },
    "contents": [
      {
        "title": "Case dossier",
        "text": "The crime summary, the victim's profile and the investigator's first notes."
      },
      {
        "title": "Suspect files",
        "text": "A background sheet and interview transcript for every suspect."
      },
      {
        "title": "Printable evidence",
        "text": "Letters, records, photographs and reports to print and lay out on your table."
      },
      {
        "title": "Hints and solution",
        "text": "A separate file. Nudges if you are stuck, then who did it, how, and what proves it."
      }
    ],
    "pricePaise": 39900,
    "mrpPaise": 0,
    "status": "draft",
    "sortOrder": 0
  },
  {
    "slug": "death-before-demo-day",
    "caseNumber": "TT-002",
    "level": 3,
    "title": "Death Before Demo Day",
    "tagline": "The product shipped at 2:14 a.m. Its founder never saw it.",
    "place": "Bengaluru",
    "year": "2023",
    "levelName": "Intermediate",
    "players": "2–6",
    "duration": "90–120 min",
    "age": "16+",
    "tone": "#1f4e5f",
    "story": [
      "Nine hours before the biggest pitch of her life, founder Ananya Rao is found in the server room of her own startup. The door log shows one entry after midnight: her own card.",
      "The team has chat threads, commit history and badge records. Every one of them tells a slightly different story. Someone edited the timeline, and they were good at it."
    ],
    "victim": {
      "name": "Ananya Rao",
      "detail": "29, founder and chief executive of a payments startup"
    },
    "suspects": [
      {
        "name": "Vikram Shetty",
        "role": "Co-founder",
        "note": "Was about to be voted off the board."
      },
      {
        "name": "Priya Nair",
        "role": "Lead engineer",
        "note": "Pushed code at 2:14 a.m. from an unknown machine."
      },
      {
        "name": "Arjun Malik",
        "role": "Investor",
        "note": "Says he never visited the office that night."
      },
      {
        "name": "Farah Khan",
        "role": "Designer",
        "note": "Deleted a message thread before the police arrived."
      },
      {
        "name": "Deepak Joshi",
        "role": "Night security",
        "note": "His round has an eighteen-minute gap."
      }
    ],
    "objectives": [
      "Rebuild the real timeline",
      "Find who used Ananya's access card",
      "Prove the motive with two exhibits"
    ],
    "exhibit": {
      "label": "Exhibit C",
      "title": "Server room door log",
      "lines": [
        "23:41  CARD 0007  A.RAO      IN",
        "23:58  CARD 0007  A.RAO      OUT",
        "00:52  CARD 0007  A.RAO      IN",
        "--:--  no exit recorded"
      ]
    },
    "contents": [
      {
        "title": "Case dossier",
        "text": "The crime summary, the victim's profile and the investigator's first notes."
      },
      {
        "title": "Suspect files",
        "text": "A background sheet and interview transcript for every suspect."
      },
      {
        "title": "Printable evidence",
        "text": "Letters, records, photographs and reports to print and lay out on your table."
      },
      {
        "title": "Hints and solution",
        "text": "A separate file. Nudges if you are stuck, then who did it, how, and what proves it."
      }
    ],
    "pricePaise": 39900,
    "mrpPaise": 0,
    "status": "draft",
    "sortOrder": 1
  },
  {
    "slug": "the-stepwell-ledger",
    "caseNumber": "TT-003",
    "level": 4,
    "title": "The Stepwell Ledger",
    "tagline": "A dead accountant, a dry well and a page that was never written.",
    "place": "Rajasthan",
    "year": "1956",
    "levelName": "Advanced",
    "players": "3–6",
    "duration": "2–3 hrs",
    "age": "16+",
    "tone": "#7a5a14",
    "story": [
      "Munim Harishankar kept the accounts of a merchant family for thirty years. One monsoon morning he is found at the foot of the old stepwell, and the family's ledger is missing its last page.",
      "Letters, receipts and a coded account book are all that remain. The money trail runs through four households, and each has a reason to want it buried."
    ],
    "victim": {
      "name": "Harishankar Vyas",
      "detail": "58, accountant to the Kothari trading house"
    },
    "suspects": [
      {
        "name": "Seth Gopal Kothari",
        "role": "Head of the house",
        "note": "His books show a profit the bank never saw."
      },
      {
        "name": "Kamla Devi",
        "role": "Eldest daughter",
        "note": "Wrote to the accountant twice in his last week."
      },
      {
        "name": "Bhairon Singh",
        "role": "Gatekeeper",
        "note": "Saw a lantern at the well, or says he did."
      },
      {
        "name": "Master Dinanath",
        "role": "Schoolteacher",
        "note": "Knows the cipher used in the ledger."
      },
      {
        "name": "Lakhan",
        "role": "Camel trader",
        "note": "Was paid in silver the next morning."
      }
    ],
    "objectives": [
      "Decode the account book",
      "Follow the missing money",
      "Name who was at the well and why"
    ],
    "exhibit": {
      "label": "Exhibit F",
      "title": "Margin note from the ledger",
      "lines": [
        "Bhadrapad, 9th day",
        "Silver out: 40.  Silver in: none.",
        "\"Count the steps, not the coins.\"",
        "(written in a different ink)"
      ]
    },
    "contents": [
      {
        "title": "Case dossier",
        "text": "The crime summary, the victim's profile and the investigator's first notes."
      },
      {
        "title": "Suspect files",
        "text": "A background sheet and interview transcript for every suspect."
      },
      {
        "title": "Printable evidence",
        "text": "Letters, records, photographs and reports to print and lay out on your table."
      },
      {
        "title": "Hints and solution",
        "text": "A separate file. Nudges if you are stuck, then who did it, how, and what proves it."
      }
    ],
    "pricePaise": 39900,
    "mrpPaise": 0,
    "status": "draft",
    "sortOrder": 2
  }
];
