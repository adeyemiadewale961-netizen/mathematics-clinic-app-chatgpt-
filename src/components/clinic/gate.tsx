import { useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Btn, Field, ThemeSwitch, primeAudio } from "@/components/clinic/chrome";
import { compactId } from "@/lib/clinic/cloud";
import { useClinic, type RegisterInput } from "@/lib/clinic/store";
import { LEVELS, type Level } from "@/lib/clinic/types";

const desks = [
  { id: "MCS 01", name: "Amara · student", pin: "2468" },
  { id: "MCT 01", name: "Chinedu · teacher", pin: "1357" },
  { id: "MCP 01", name: "Halima · parent", pin: "9753" },
  { id: "MCA 01", name: "Ifeoma · lead", pin: "8080" },
];

export function Gate() {
  const login = useClinic((s) => s.login);
  const enterDesk = useClinic((s) => s.enterDesk);
  const register = useClinic((s) => s.register);
  const resetPin = useClinic((s) => s.resetPin);
  const remembered = useClinic((s) => s.rememberedId);
  const theme = useClinic((s) => s.theme);
  const logo = theme === "soft" ? "/brand/logo-dark.jpg" : "/brand/logo.jpg";
  const [mode, setMode] = useState<"enter" | "register" | "reset">("enter");
  const [clinicId, setClinicId] = useState(remembered || "MCS01");
  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [otp, setOtp] = useState("");
  const [sent, setSent] = useState("");
  const [whose, setWhose] = useState<null | "google" | "id">(null);
  const [form, setForm] = useState<RegisterInput>({
    fullName: "",
    phone: "",
    email: "",
    gender: "",
    salutation: "",
    age: 13,
    level: 1,
    pin: "",
    role: "student",
    photo: "",
    state: "Lagos",
    birthYear: 2012,
  });

  const finishGoogle = (mine: boolean) => {
    primeAudio();
    if (!mine) {
      setWhose(null);
      setError("A friend's phone does not stay signed in. Use Clinic ID and the 4-digit PIN.");
      return;
    }
    enterDesk("MCS 01");
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col bg-paper px-4 py-6">
      <div className="mb-4 flex items-center justify-between">
        <p className="text-xs font-semibold tracking-wide text-muted uppercase">Theme</p>
        <ThemeSwitch />
      </div>
      <img src={logo} alt="Mathematics Clinic" className="mx-auto h-28 w-auto bg-black object-contain" />
      <h1 className="mt-4 text-center font-display text-4xl text-navy">Mathematics Clinic</h1>
      <p className="mt-2 text-center text-sm text-muted">
        Sign in with Google, or with your Clinic ID (MCS01, MCS100, MCS1000) and a 4-digit PIN. The phone does not lock by itself.
      </p>

      {whose ? (
        <div className="mt-4 rounded-2xl border border-line bg-card p-4">
          <p className="font-semibold">Is this your phone or a friend's phone?</p>
          <p className="mt-1 text-sm text-muted">Your phone can stay open. A friend's phone will ask for the PIN next time and will not keep the session.</p>
          <div className="mt-3 flex gap-2">
            <Btn
              className="flex-1"
              onClick={() => {
                if (whose === "google") finishGoogle(true);
                else setWhose(null);
              }}
            >
              My phone
            </Btn>
            <Btn
              className="flex-1"
              tone="ghost"
              onClick={() => {
                if (whose === "google") finishGoogle(false);
                else {
                  setWhose(null);
                  setError("On a friend's phone, enter the Clinic ID and PIN. Nothing else is saved.");
                }
              }}
            >
              Friend's phone
            </Btn>
          </div>
        </div>
      ) : null}

      {mode === "enter" ? (
        <form
          className="mt-6 space-y-3"
          onSubmit={async (event) => {
            event.preventDefault();
            primeAudio();
            const message = await login(clinicId, pin);
            setError(message ?? "");
          }}
        >
          <Btn
            type="button"
            tone="paper"
            className="w-full"
            onClick={() => {
              primeAudio();
              setWhose("google");
            }}
          >
            Continue with Google
          </Btn>
          <Btn
            type="button"
            tone="ghost"
            className="w-full"
            onClick={() => {
              primeAudio();
              setWhose("google");
            }}
          >
            Continue with Facebook
          </Btn>
          <p className="text-center text-xs text-muted">Google or Facebook is first. Phone is optional. PIN reset is email only — never SMS.</p>
          <label className="block text-sm font-semibold">
            Clinic ID
            <Field className="mt-1" value={clinicId} onChange={(event) => setClinicId(event.target.value.toUpperCase())} placeholder="MCS01" aria-label="Clinic ID" />
          </label>
          <label className="block text-sm font-semibold">
            4-digit PIN
            <SecretField className="mt-1" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" maxLength={4} aria-label="4-digit PIN" />
          </label>
          {error ? <p className="text-sm text-miss">{error}</p> : null}
          <Btn type="submit" className="w-full">
            Enter the hub
          </Btn>
        </form>
      ) : null}

      {mode === "register" ? (
        <form
          className="mt-6 space-y-3"
          onSubmit={async (event) => {
            event.preventDefault();
            primeAudio();
            const message = await register(form);
            setError(message ?? "");
          }}
        >
          <Field placeholder="Full name" value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} aria-label="Full name" />
          <Field placeholder="Email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} aria-label="Email" />
          <Field placeholder="Phone (optional)" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} aria-label="Phone" />
          <Field placeholder="State" value={form.state ?? ""} onChange={(event) => setForm({ ...form, state: event.target.value })} aria-label="State" />
          <Field placeholder="Year of birth" type="number" value={form.birthYear ?? 2012} onChange={(event) => setForm({ ...form, birthYear: Number(event.target.value) })} aria-label="Year of birth" />
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm font-semibold">
              Gender
              <select
                required
                className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm"
                value={form.gender}
                onChange={(event) => setForm({ ...form, gender: event.target.value })}
              >
                <option value="">Select gender</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
              </select>
            </label>
            <label className="text-sm font-semibold">
              Age
              <Field className="mt-1" type="number" value={form.age} onChange={(event) => setForm({ ...form, age: Number(event.target.value) })} />
            </label>
          </div>
          <label className="block text-sm font-semibold">
            Academic level
            <select
              className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm"
              value={form.level}
              onChange={(event) => setForm({ ...form, level: Number(event.target.value) as Level })}
            >
              {LEVELS.map((level) => (
                <option key={level.id} value={level.id}>
                  {level.name} · {level.band}
                </option>
              ))}
            </select>
          </label>
          {(form.role === "teacher" || form.role === "parent") ? (
            <label className="block text-sm font-semibold">
              Title
              <select required className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm" value={form.salutation ?? ""} onChange={(event) => setForm({ ...form, salutation: event.target.value as "Mr" | "Miss" | "Mrs" | "" })}>
                <option value="">Select title</option>
                <option value="Mr">Mr</option>
                <option value="Miss">Miss</option>
                <option value="Mrs">Mrs</option>
              </select>
            </label>
          ) : null}
          <label className="block text-sm font-semibold">
            Role
            <select
              className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-card px-3 text-sm"
              value={form.role}
              onChange={(event) => { const role = event.target.value as RegisterInput["role"]; setForm({ ...form, role, salutation: role === "student" ? "" : form.salutation }); }}
            >
              <option value="student">Student</option>
              <option value="teacher">Teacher</option>
              <option value="parent">Parent</option>
            </select>
          </label>
          <SecretField placeholder="4-digit PIN" value={form.pin} onChange={(event) => setForm({ ...form, pin: event.target.value.replace(/\D/g, "").slice(0, 4) })} inputMode="numeric" maxLength={4} aria-label="PIN" />
          <label className="block text-sm font-semibold">
            Profile portrait
            <input
              className="mt-1 block w-full text-sm"
              type="file"
              accept="image/*"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                const dataUrl = await compress(file);
                setForm({ ...form, photo: dataUrl });
              }}
            />
          </label>
          {form.photo ? <img src={form.photo} alt="" className="size-16 rounded-full object-cover" /> : null}
          {error ? <p className="text-sm text-miss">{error}</p> : null}
          <Btn type="submit" className="w-full" tone="clinic">
            Create my record
          </Btn>
        </form>
      ) : null}

      {mode === "reset" ? (
        <form
          className="mt-6 space-y-3"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!sent || otp.trim() !== sent) {
              setError("The email code does not match.");
              return;
            }
            const message = await resetPin(email, pin);
            setError(message ?? "");
            if (!message) setMode("enter");
          }}
        >
          <p className="text-sm text-muted">If this record has an email, the code goes there at once. There is no SMS. If there is no email, an admin is told — the clinic does not pay for texts.</p>
          <Field value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Email on the record" aria-label="Email" />
          <Btn
            type="button"
            tone="ghost"
            className="w-full"
            onClick={() => {
              const code = String(Math.floor(100000 + Math.random() * 900000));
              setSent(code);
              setError("");
            }}
          >
            Send code to email
          </Btn>
          {sent ? (
            <p className="rounded-2xl bg-mist p-3 text-sm">
              Demo inbox code <span className="font-semibold tabular-nums">{sent}</span>. On the live clinic this arrives in email, not as a paid text.
            </p>
          ) : null}
          <Field value={otp} onChange={(event) => setOtp(event.target.value)} placeholder="Email code" aria-label="Email code" />
          <SecretField value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="New 4-digit PIN" aria-label="New PIN" maxLength={4} inputMode="numeric" />
          {error ? <p className="text-sm text-miss">{error}</p> : null}
          <Btn type="submit" className="w-full">
            Replace PIN
          </Btn>
        </form>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2 text-sm font-semibold">
        <button className="text-navy" onClick={() => { setMode("enter"); setError(""); }}>
          Sign in
        </button>
        <button className="text-navy" onClick={() => { setMode("register"); setError(""); }}>
          Register
        </button>
        <button className="text-navy" onClick={() => { setMode("reset"); setError(""); }}>
          Reset PIN
        </button>
      </div>

      <div className="mt-6">
        <p className="text-xs font-semibold tracking-wide text-muted uppercase">Preview desks</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {desks.map((desk) => (
            <button
              key={desk.id}
              className="rounded-2xl border border-line bg-card px-3 py-3 text-left"
              onClick={() => {
                primeAudio();
                enterDesk(desk.id);
              }}
            >
              <span className="block text-sm font-semibold">{desk.name}</span>
              <span className="text-xs text-muted">{compactId(desk.id)} · PIN {desk.pin}</span>
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}

export function LockGate() {
  const remembered = useClinic((s) => s.rememberedId);
  const login = useClinic((s) => s.login);
  const theme = useClinic((s) => s.theme);
  const logo = theme === "soft" ? "/brand/logo-dark.jpg" : "/brand/logo.jpg";
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center bg-paper px-6 text-center">
      <img src={logo} alt="" className="h-24 w-auto bg-black object-contain" />
      <h1 className="mt-4 font-display text-4xl text-navy">Locked</h1>
      <p className="mt-2 text-sm text-muted">{remembered || "Clinic ID"} is still on this phone. Enter the 4-digit PIN. It does not lock by itself.</p>
      <form
        className="mt-4 w-full space-y-3"
        onSubmit={async (event) => {
          event.preventDefault();
          const message = await login(remembered, pin);
          setError(message ?? "");
        }}
      >
        <SecretField value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" maxLength={4} aria-label="PIN" placeholder="4-digit PIN" />
        {error ? <p className="text-sm text-miss">{error}</p> : null}
        <Btn type="submit" className="w-full">Unlock</Btn>
      </form>
    </main>
  );
}

export function Away() {
  const setHub = useClinic((s) => s.setHub);
  const me = useClinic((s) => s.me());
  const theme = useClinic((s) => s.theme);
  const logo = theme === "soft" ? "/brand/logo-dark.jpg" : "/brand/logo.jpg";
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center bg-paper px-6 text-center">
      <img src={logo} alt="" className="h-24 w-auto bg-black object-contain" />
      <h1 className="mt-4 font-display text-4xl text-navy">Outside the hub</h1>
      <p className="mt-2 text-sm text-muted">
        {me?.fullName}, you left with a second press on the double arrow. The register is still yours.
      </p>
      <Btn className="mt-6" onClick={() => setHub(true)}>
        Return to the hub
      </Btn>
    </main>
  );
}


function SecretField({
  className = "",
  ...props
}: ComponentProps<typeof Field>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className={`relative ${className}`}>
      <Field {...props} type={visible ? "text" : "password"} className="pr-12" />
      <button
        type="button"
        className="absolute right-2 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-muted"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? "Hide PIN" : "Show PIN"}
        aria-pressed={visible}
      >
        {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
    </div>
  );
}

function compress(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the portrait."));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 480 / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
