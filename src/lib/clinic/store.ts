          note = ` ${get().streakBonus} streak coins for ${streak} days in a row.`;
        }
        set({
          people: get().people.map((p) => (p.id === person.id ? { ...p, coins } : p)),
          visits: { ...get().visits, [person.id]: { last: today, streak, paid: streak >= 4 ? today : prior?.paid ?? "" } },
          sessionUserId: person.id,
          hubOpen: true,
          locked: false,
          rememberedId: compactId(person.id),
          activeTab: "home",
        });
        get().notice(`${person.fullName} entered as ${compactId(person.id)}.${note}`, "auth");
        if (note) get().flash(note.trim());
        return null;
      },
      enterDesk: (id) => {
        const person = get().people.find((p) => p.id === id || compactId(p.id) === compactId(id));
        if (!person) return;
        const today = new Date().toISOString().slice(0, 10);
        const prior = get().visits[person.id];
        set({
          sessionUserId: person.id,
          hubOpen: true,
          locked: false,
          rememberedId: compactId(person.id),
          activeTab: "home",
          visits: { ...get().visits, [person.id]: { last: today, streak: prior?.streak || 1, paid: prior?.paid ?? "" } },
        });
        get().notice(`${person.fullName} opened a preview desk.`, "auth");
      },
      logout: () => set({ sessionUserId: null, hubOpen: true, locked: false, liveId: null, paperTab: null, lessonHold: null }),
      lockDesk: () => {
        const me = get().me();
        set({ locked: true, rememberedId: me ? compactId(me.id) : get().rememberedId });
      },
      verifyPin: async (id, pin) => {
        const person = get().people.find((p) => p.id === id);
        if (!person || !/^\d{4}$/.test(pin)) return false;
        return (await digestPin(pin)) === person.pinHash;
      },
      logoutOthers: () => {
        const me = get().me();
        if (!me) return;
        set({ rememberedId: compactId(me.id) });
        get().notice(`${compactId(me.id)} signed out of other phones. Those phones still remember the Clinic ID and only ask for the PIN.`, "auth");
        get().flash("Other phones must enter the PIN again. This phone stays open.");
      },
      register: async (input) => {
        if (!input.photo) return "A profile portrait is required.";
        if (!/^\d{4}$/.test(input.pin)) return "The security PIN must be 4 digits.";
        const email = input.email.trim().toLowerCase();
        if (!input.fullName.trim()) return "Please enter the person's full name.";
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return "Enter a valid email address, or leave email blank and provide a phone number.";
        }
        if (input.gender !== "Male" && input.gender !== "Female") return "Please select Male or Female for gender.";
        if ((input.role === "teacher" || input.role === "parent") && !["Mr", "Miss", "Mrs"].includes(input.salutation ?? "")) return "Please select Mr, Miss, or Mrs.";
        if (input.age < 5 || input.age > 99) return "Age looks out of range.";
        const phone = input.phone.trim().replace(/\s+/g, "");
        if (!phone) return "A phone number is required to create a Mathematics Clinic account.";
        if (phone && phone.replace(/\D/g, "").length < 8) return "That phone number looks too short.";
        if (get().people.some((p) => (phone && p.phone.replace(/\s+/g, "") === phone) || (email && p.email.toLowerCase() === email))) {
          return "That phone number or email is already on the register.";
        }
        const prefix = input.role === "teacher" ? "MCT" : input.role === "parent" ? "MCP" : "MCS";
        const person: Person = {