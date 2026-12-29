import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Barcode,
  Bot,
  Check,
  ChevronDown,
  Globe,
  Landmark,
  Moon,
  Package,
  ReceiptText,
  ShieldCheck,
  ShoppingCart,
  Sun,
  TrendingUp,
  Users,
} from 'lucide-react';
import { api } from '../lib/api';
import { LANDING_LANGUAGES } from '../lib/brand';
import { INDIAN_STATES } from '../lib/billing';
import {
  DEFAULT_REGISTRATION_CURRENCY,
  DEFAULT_REGISTRATION_STATE,
  type RegistrationDraft,
} from '../lib/registrationDraft';
import type { BusinessWorkspace, PublicUser, RoleName } from '../types';

interface AuthScreenProps {
  dark: boolean;
  onToggleDark: () => void;
  language: string;
  onLanguageChange: (language: string) => void;
  initialTab?: 'login' | 'signup';
  initialRegistration?: RegistrationDraft;
  onRegistrationDraft?: (draft: RegistrationDraft) => void;
  onContinueToSetup?: () => void;
  onAuthenticated: (payload: {
    token: string;
    role: RoleName;
    user: PublicUser;
    businesses: BusinessWorkspace[];
    toast?: string;
  }) => void;
}

const FEATURES = [
  {
    icon: ReceiptText,
    key: 'f1',
    name: 'Smart Billing',
    desc: 'Create GST and non-GST bills in seconds.',
  },
  {
    icon: Landmark,
    key: 'f2',
    name: 'GST & Non-GST',
    desc: 'GST and non-GST billing with correct tax split.',
  },
  {
    icon: Package,
    key: 'f3',
    name: 'Inventory',
    desc: 'Track stock, low stock and reorder levels.',
  },
  {
    icon: ShoppingCart,
    key: 'f4',
    name: 'POS',
    desc: 'Fast counter billing for walk-in customers.',
  },
  {
    icon: Bot,
    key: 'f5',
    name: 'AI Copilot',
    desc: 'Answers from your sales, stock and customers.',
  },
  {
    icon: Barcode,
    key: 'f6',
    name: 'Barcode',
    desc: 'Generate and print barcodes for every product.',
  },
  {
    icon: Users,
    key: 'f7',
    name: 'Customers CRM',
    desc: 'Customer details, dues and loyalty in one place.',
  },
  {
    icon: TrendingUp,
    key: 'f8',
    name: 'Reports',
    desc: 'Sales, profit, GST and expense reports.',
  },
];

type LandingKey =
  | 'hero1'
  | 'hero2'
  | 'features'
  | 'f1'
  | 'f2'
  | 'f3'
  | 'f4'
  | 'f5'
  | 'f6'
  | 'f7'
  | 'f8'
  | 'secureLogin'
  | 'createAccount'
  | 'businessLogin'
  | 'createYourAccount'
  | 'login'
  | 'signUp'
  | 'email'
  | 'password'
  | 'loginTo';

const TEXT: Record<string, Partial<Record<LandingKey, string>>> = {
  English: {},
  Tamil: {
    hero1: 'ஒரே தளம்.',
    hero2: 'முழுமையான வணிகக் கட்டுப்பாடு.',
    features: 'அம்சங்கள்',
    f1: 'ஸ்மார்ட் பில்லிங்',
    f2: 'ஜிஎஸ்டி & நான்-ஜிஎஸ்டி',
    f3: 'சரக்கு',
    f4: 'பிஓஎஸ்',
    f5: 'AI துணை',
    f6: 'பார்கோட்',
    f7: 'வாடிக்கையாளர் CRM',
    f8: 'அறிக்கைகள்',
    secureLogin: 'பாதுகாப்பான உள்நுழைவு',
    createAccount: 'கணக்கை உருவாக்கு',
    businessLogin: 'வணிக உள்நுழைவு',
    createYourAccount: 'உங்கள் கணக்கை உருவாக்கவும்',
    login: 'உள்நுழை',
    signUp: 'பதிவு செய்ய',
    email: 'மின்னஞ்சல் முகவரி',
    password: 'கடவுச்சொல்',
    loginTo: 'ShopiQ இல் உள்நுழைக',
  },
  Hindi: {
    hero1: 'एक मंच।',
    hero2: 'पूर्ण व्यवसाय नियंत्रण।',
    features: 'विशेषताएँ',
    f1: 'स्मार्ट बिलिंग',
    f2: 'जीएसटी और नॉन-जीएसटी',
    f3: 'इन्वेंटरी',
    f4: 'पीओएस',
    f5: 'एआई कोपायलट',
    f6: 'बारकोड',
    f7: 'ग्राहक CRM',
    f8: 'रिपोर्ट',
    secureLogin: 'सुरक्षित लॉगिन',
    createAccount: 'खाता बनाएं',
    businessLogin: 'व्यावसायिक लॉगिन',
    createYourAccount: 'अपना खाता बनाएं',
    login: 'लॉगिन',
    signUp: 'साइन अप',
    email: 'ईमेल पता',
    password: 'पासवर्ड',
    loginTo: 'ShopiQ में लॉगिन करें',
  },
  Telugu: {
    hero1: 'ఒకే వేదిక.',
    hero2: 'పూర్తి వ్యాపార నియంత్రణ.',
    features: 'ఫీచర్లు',
    f1: 'స్మార్ట్ బిల్లింగ్',
    f2: 'GST & నాన్-GST',
    f3: 'ఇన్వెంటరీ',
    f4: 'POS',
    f5: 'AI కోపైలట్',
    f6: 'బార్‌కోడ్',
    f7: 'కస్టమర్ CRM',
    f8: 'నివేదికలు',
    secureLogin: 'సురక్షిత లాగిన్',
    createAccount: 'ఖాతా సృష్టించండి',
    businessLogin: 'వ్యాపార లాగిన్',
    createYourAccount: 'మీ ఖాతాను సృష్టించండి',
    login: 'లాగిన్',
    signUp: 'సైన్ అప్',
    email: 'ఇమెయిల్ చిరునామా',
    password: 'పాస్‌వర్డ్',
    loginTo: 'ShopiQ కు లాగిన్ అవ్వండి',
  },
  Malayalam: {
    hero1: 'ഒരു പ്ലാറ്റ്ഫോം.',
    hero2: 'പൂർണ്ണ ബിസിനസ് നിയന്ത്രണം.',
    features: 'സവിശേഷതകൾ',
    f1: 'സ്മാർട്ട് ബില്ലിംഗ്',
    f2: 'ജിഎസ്ടി & നോൺ-ജിഎസ്ടി',
    f3: 'ഇൻവെന്ററി',
    f4: 'പിഒഎസ്',
    f5: 'എഐ കോപൈലറ്റ്',
    f6: 'ബാർകോഡ്',
    f7: 'കസ്റ്റമർ സിആർഎം',
    f8: 'റിപ്പോർട്ടുകൾ',
    secureLogin: 'സുരക്ഷിത ലോഗിൻ',
    createAccount: 'അക്കൗണ്ട് സൃഷ്ടിക്കുക',
    businessLogin: 'ബിസിനസ് ലോഗിൻ',
    createYourAccount: 'നിങ്ങളുടെ അക്കൗണ്ട് സൃഷ്ടിക്കുക',
    login: 'ലോഗിൻ',
    signUp: 'സൈൻ അപ്പ്',
    email: 'ഇമെയിൽ വിലാസം',
    password: 'പാസ്‌വേഡ്',
    loginTo: 'ShopiQ ലേക്ക് ലോഗിൻ ചെയ്യുക',
  },
  Kannada: {
    hero1: 'ಒಂದೇ ವೇದಿಕೆ.',
    hero2: 'ಸಂಪೂರ್ಣ ವ್ಯಾಪಾರ ನಿಯಂತ್ರಣ.',
    features: 'ವೈಶಿಷ್ಟ್ಯಗಳು',
    f1: 'ಸ್ಮಾರ್ಟ್ ಬಿಲ್ಲಿಂಗ್',
    f2: 'ಜಿಎಸ್ಟಿ ಮತ್ತು ನಾನ್-ಜಿಎಸ್ಟಿ',
    f3: 'ಇನ್ವೆಂಟರಿ',
    f4: 'POS',
    f5: 'AI ಕೋಪೈಲಟ್',
    f6: 'ಬಾರ್‌ಕೋಡ್',
    f7: 'ಗ್ರಾಹಕ CRM',
    f8: 'ವರದಿಗಳು',
    secureLogin: 'ಸುರಕ್ಷಿತ ಲಾಗಿನ್',
    createAccount: 'ಖಾತೆ ರಚಿಸಿ',
    businessLogin: 'ವ್ಯಾಪಾರ ಲಾಗಿನ್',
    createYourAccount: 'ನಿಮ್ಮ ಖಾತೆ ರಚಿಸಿ',
    login: 'ಲಾಗಿನ್',
    signUp: 'ಸೈನ್ ಅಪ್',
    email: 'ಇಮೇಲ್ ವಿಳಾಸ',
    password: 'ಪಾಸ್‌ವರ್ಡ್',
    loginTo: 'ShopiQ ಗೆ ಲಾಗಿನ್ ಆಗಿ',
  },
  Marathi: {
    hero1: 'एकच व्यासपीठ.',
    hero2: 'संपूर्ण व्यवसाय नियंत्रण.',
    features: 'वैशिष्ट्ये',
    f1: 'स्मार्ट बिलिंग',
    f2: 'जीएसटी आणि नॉन-जीएसटी',
    f3: 'इन्व्हेंटरी',
    f4: 'पीओएस',
    f5: 'एआय कोपायलट',
    f6: 'बारकोड',
    f7: 'ग्राहक CRM',
    f8: 'अहवाल',
    secureLogin: 'सुरक्षित लॉगिन',
    createAccount: 'खाते तयार करा',
    businessLogin: 'व्यावसायिक लॉगिन',
    createYourAccount: 'तुमचे खाते तयार करा',
    login: 'लॉगिन',
    signUp: 'साइन अप',
    email: 'ईमेल पत्ता',
    password: 'पासवर्ड',
    loginTo: 'ShopiQ मध्ये लॉगिन करा',
  },
  Bengali: {
    hero1: 'এক প্ল্যাটফর্ম।',
    hero2: 'সম্পূর্ণ ব্যবসা নিয়ন্ত্রণ।',
    features: 'বৈশিষ্ট্য',
    f1: 'স্মার্ট বিলিং',
    f2: 'জিএসটি ও নন-জিএসটি',
    f3: 'ইনভেন্টরি',
    f4: 'পিওএস',
    f5: 'এআই কোপাইলট',
    f6: 'বারকোড',
    f7: 'গ্রাহক CRM',
    f8: 'রিপোর্ট',
    secureLogin: 'নিরাপদ লগইন',
    createAccount: 'অ্যাকাউন্ট তৈরি করুন',
    businessLogin: 'ব্যবসায়িক লগইন',
    createYourAccount: 'আপনার অ্যাকাউন্ট তৈরি করুন',
    login: 'লগইন',
    signUp: 'সাইন আপ',
    email: 'ইমেইল ঠিকানা',
    password: 'পাসওয়ার্ড',
    loginTo: 'ShopiQ-এ লগইন করুন',
  },
  Gujarati: {
    hero1: 'એક પ્લેટફોર્મ.',
    hero2: 'સંપૂર્ણ વ્યવસાય નિયંત્રણ.',
    features: 'વિશેષતાઓ',
    f1: 'સ્માર્ટ બિલિંગ',
    f2: 'જીએસટી અને નોન-જીએસટી',
    f3: 'ઇન્વેન્ટરી',
    f4: 'પીઓએસ',
    f5: 'એઆઈ કોપાઇલટ',
    f6: 'બારકોડ',
    f7: 'ગ્રાહક CRM',
    f8: 'રિપોર્ટ્સ',
    secureLogin: 'સુરક્ષિત લોગિન',
    createAccount: 'ખાતું બનાવો',
    businessLogin: 'વ્યવસાય લોગિન',
    createYourAccount: 'તમારું ખાતું બનાવો',
    login: 'લોગિન',
    signUp: 'સાઇન અપ',
    email: 'ઇમેઇલ સરનામું',
    password: 'પાસવર્ડ',
    loginTo: 'ShopiQ માં લોગિન કરો',
  },
  Punjabi: {
    hero1: 'ਇੱਕ ਪਲੇਟਫਾਰਮ।',
    hero2: 'ਪੂਰਾ ਕਾਰੋਬਾਰ ਨਿਯੰਤਰਣ।',
    features: 'ਵਿਸ਼ੇਸ਼ਤਾਵਾਂ',
    f1: 'ਸਮਾਰਟ ਬਿਲਿੰਗ',
    f2: 'ਜੀਐਸਟੀ ਅਤੇ ਨਾਨ-ਜੀਐਸਟੀ',
    f3: 'ਇਨਵੈਂਟਰੀ',
    f4: 'ਪੀਓਐਸ',
    f5: 'ਏਆਈ ਕੋਪਾਇਲਟ',
    f6: 'ਬਾਰਕੋਡ',
    f7: 'ਗਾਹਕ CRM',
    f8: 'ਰਿਪੋਰਟਾਂ',
    secureLogin: 'ਸੁਰੱਖਿਅਤ ਲੌਗਇਨ',
    createAccount: 'ਖਾਤਾ ਬਣਾਓ',
    businessLogin: 'ਕਾਰੋਬਾਰੀ ਲੌਗਇਨ',
    createYourAccount: 'ਆਪਣਾ ਖਾਤਾ ਬਣਾਓ',
    login: 'ਲੌਗਇਨ',
    signUp: 'ਸਾਈਨ ਅੱਪ',
    email: 'ਈਮੇਲ ਪਤਾ',
    password: 'ਪਾਸਵਰਡ',
    loginTo: 'ShopiQ ਵਿੱਚ ਲੌਗਇਨ ਕਰੋ',
  },
  Odia: {
    hero1: 'ଏକ ପ୍ଲାଟଫର୍ମ।',
    hero2: 'ସମ୍ପୂର୍ଣ୍ଣ ବ୍ୟବସାୟ ନିୟନ୍ତ୍ରଣ।',
    features: 'ବୈଶିଷ୍ଟ୍ୟ',
    f1: 'ସ୍ମାର୍ଟ ବିଲିଂ',
    f2: 'ଜିଏସଟି ଏବଂ ନନ୍-ଜିଏସଟି',
    f3: 'ଇନଭେଣ୍ଟୋରୀ',
    f4: 'ପିଓଏସ୍',
    f5: 'ଏଆଇ କୋପାଇଲଟ',
    f6: 'ବାରକୋଡ',
    f7: 'ଗ୍ରାହକ CRM',
    f8: 'ରିପୋର୍ଟ',
    secureLogin: 'ସୁରକ୍ଷିତ ଲଗଇନ',
    createAccount: 'ଖାତା ସୃଷ୍ଟି କରନ୍ତୁ',
    businessLogin: 'ବ୍ୟବସାୟ ଲଗଇନ',
    createYourAccount: 'ଆପଣଙ୍କ ଖାତା ସୃଷ୍ଟି କରନ୍ତୁ',
    login: 'ଲଗଇନ',
    signUp: 'ସାଇନ୍ ଅପ୍',
    email: 'ଇମେଲ୍ ଠିକଣା',
    password: 'ପାସୱାର୍ଡ',
    loginTo: 'ShopiQ ରେ ଲଗଇନ୍ କରନ୍ତୁ',
  },
  Assamese: {
    hero1: 'এটা প্লেটফৰ্ম।',
    hero2: 'সম্পূৰ্ণ ব্যৱসায় নিয়ন্ত্ৰণ।',
    features: 'বৈশিষ্ট্য',
    f1: 'স্মাৰ্ট বিলিং',
    f2: 'জিএছটি আৰু নন-জিএছটি',
    f3: 'ইনভেণ্টৰি',
    f4: "পিঅ'এছ",
    f5: "এআই ক'পাইলট",
    f6: "বাৰক'ড",
    f7: 'গ্ৰাহক CRM',
    f8: 'ৰিপৰ্ট',
    secureLogin: 'সুৰক্ষিত লগইন',
    createAccount: 'একাউণ্ট তৈয়াৰ কৰক',
    businessLogin: 'ব্যৱসায়িক লগইন',
    createYourAccount: 'আপোনাৰ একাউণ্ট তৈয়াৰ কৰক',
    login: 'লগইন',
    signUp: 'ছাইন আপ',
    email: 'ইমেইল ঠিকনা',
    password: 'পাছৱৰ্ড',
    loginTo: 'ShopiQ ত লগইন কৰক',
  },
  Urdu: {
    hero1: 'ایک پلیٹ فارم۔',
    hero2: 'مکمل کاروباری کنٹرول۔',
    features: 'خصوصیات',
    f1: 'اسمارٹ بلنگ',
    f2: 'جی ایس ٹی اور نان جی ایس ٹی',
    f3: 'انوینٹری',
    f4: 'پی او ایس',
    f5: 'اے آئی کوپائلٹ',
    f6: 'بارکوڈ',
    f7: 'کسٹمر CRM',
    f8: 'رپورٹس',
    secureLogin: 'محفوظ لاگ ان',
    createAccount: 'اکاؤنٹ بنائیں',
    businessLogin: 'کاروباری لاگ ان',
    createYourAccount: 'اپنا اکاؤنٹ بنائیں',
    login: 'لاگ ان',
    signUp: 'سائن اپ',
    email: 'ای میل پتہ',
    password: 'پاس ورڈ',
    loginTo: 'ShopiQ میں لاگ ان کریں',
  },
};

const DEFAULT_TEXT: Record<LandingKey, string> = {
  hero1: 'One Platform.',
  hero2: 'Complete Business Control.',
  features: 'Features',
  f1: 'Smart Billing',
  f2: 'GST & Non-GST',
  f3: 'Inventory',
  f4: 'POS',
  f5: 'AI Copilot',
  f6: 'Barcode',
  f7: 'Customers CRM',
  f8: 'Reports',
  secureLogin: 'Secure Login',
  createAccount: 'Create Account',
  businessLogin: 'Business Login',
  createYourAccount: 'Create your account',
  login: 'Login',
  signUp: 'Sign Up',
  email: 'Email address',
  password: 'Password',
  loginTo: 'Login to ShopiQ',
};

function LanguageSelect({
  lang,
  onChange,
}: {
  lang: string;
  onChange: (lang: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = LANDING_LANGUAGES.find((item) => item.code === lang) || LANDING_LANGUAGES[0];

  return (
    <div className="relative inline-block">
      <button
        type="button"
        className="auth-lang-btn btn !py-2.5 flex items-center gap-1.5"
        aria-label="Select language"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Globe size={16} />
        <span>Language: {current.label}</span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <div
          role="listbox"
          aria-label="Language"
          className="auth-lang-menu absolute left-1/2 -translate-x-1/2 top-full mt-1.5 w-48 max-h-64 overflow-y-auto scrollthin p-1.5 z-40 text-left"
        >
          {LANDING_LANGUAGES.map((item) => (
            <button
              key={item.code}
              type="button"
              role="option"
              aria-selected={item.code === lang}
              className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-[13px] font-semibold hover:bg-slate-100"
              style={
                item.code === lang
                  ? { color: 'var(--auth-accent, #7C3AED)' }
                  : { color: 'var(--auth-text, #111827)' }
              }
              onClick={() => {
                onChange(item.code);
                setOpen(false);
              }}
            >
              <span>{item.label}</span>
              {item.code === lang && <Check size={15} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function AuthScreen({
  dark,
  onToggleDark,
  language,
  onLanguageChange,
  initialTab = 'login',
  initialRegistration,
  onRegistrationDraft,
  onContinueToSetup,
  onAuthenticated,
}: AuthScreenProps) {
  const [tab, setTab] = useState<'login' | 'signup'>(initialTab);
  const [email, setEmail] = useState(initialRegistration?.email || '');
  const [password, setPassword] = useState(initialRegistration?.password || '');
  const [name, setName] = useState(initialRegistration?.name || '');
  const [businessName, setBusinessName] = useState(initialRegistration?.businessName || '');
  const [mobile, setMobile] = useState(initialRegistration?.mobile || '');
  const [confirm, setConfirm] = useState(initialRegistration?.confirm || '');
  const [address, setAddress] = useState(initialRegistration?.address || '');
  const [state, setState] = useState(
    initialRegistration?.state || DEFAULT_REGISTRATION_STATE
  );
  const [currency, setCurrency] = useState(
    initialRegistration?.currency || DEFAULT_REGISTRATION_CURRENCY
  );
  const [acceptedTerms, setAcceptedTerms] = useState(
    initialRegistration?.acceptedTerms ?? false
  );
  const [fieldErrors, setFieldErrors] = useState<{
    address?: string;
    state?: string;
    currency?: string;
  }>({});
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const t = (key: LandingKey) => TEXT[language]?.[key] || DEFAULT_TEXT[key];

  const handleLogin = async (e?: FormEvent) => {
    e?.preventDefault();
    setError('');
    if (!email.includes('@')) {
      setError('Enter a valid email address');
      return;
    }
    if (password.length < 4) {
      setError('Password must be at least 4 characters');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.login({ email: email.trim(), password });
      onAuthenticated({
        token: res.token,
        role: res.role,
        user: res.user,
        businesses: res.businesses,
        toast: `Signed in as ${res.user.name}`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid email or password');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignup = (e?: FormEvent) => {
    e?.preventDefault();
    setError('');
    setSuccess('');
    if (!name.trim() || !businessName.trim() || !mobile.trim() || !email.trim()) {
      setError('All fields are required');
      return;
    }
    if (!email.includes('@')) {
      setError('Enter a valid email address');
      return;
    }
    const nextFieldErrors: { address?: string; state?: string; currency?: string } = {};
    if (!address.trim()) nextFieldErrors.address = 'Address is required';
    if (!state.trim()) nextFieldErrors.state = 'State is required';
    if (!currency.trim()) nextFieldErrors.currency = 'Currency is required';
    setFieldErrors(nextFieldErrors);
    if (nextFieldErrors.address || nextFieldErrors.state || nextFieldErrors.currency) {
      return;
    }
    if (!acceptedTerms) {
      setError('Please accept the Terms and Conditions');
      return;
    }
    onRegistrationDraft?.({
      name,
      businessName,
      mobile,
      email,
      address,
      state,
      currency,
      password,
      confirm,
      acceptedTerms,
    });
    onContinueToSetup?.();
  };

  return (
    <div
      className={`${dark ? 'app-dark' : 'app-light'} auth-page`}
      style={{
        minHeight: '100dvh',
        paddingTop: 'var(--safe-area-inset-top)',
      }}
    >
      <div className="max-w-6xl mx-auto px-4 py-6 sm:py-10">
        <div className="auth-layout">
          <aside className="auth-hero rise">
            <div
              className="text-[34px] sm:text-[40px] font-bold leading-none"
              style={{ fontFamily: 'Poppins, Inter, sans-serif' }}
            >
              Shop<span className="grad-text">iQ</span>
            </div>

            <h1 className="text-[clamp(28px,4.4vw,44px)] leading-[1.08] mt-6">
              {t('hero1')}
              <br />
              <span className="grad-text">{t('hero2')}</span>
            </h1>

            <p className="mt-4 text-sm leading-relaxed max-w-md" style={{ color: '#C7D2FE' }}>
              Smart billing, inventory, customers and growth — all in one place.
            </p>

            <div className="mt-7 space-y-1">
              {FEATURES.slice(0, 4).map((feature) => (
                <div key={feature.name} className="auth-feature-row">
                  <span className="auth-feature-check">
                    <Check size={14} />
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold text-white">
                      {t(feature.key as LandingKey)}
                    </span>
                    <span className="block text-[13px]" style={{ color: '#A5B4FC' }}>
                      {feature.desc}
                    </span>
                  </span>
                </div>
              ))}
            </div>

          </aside>

          <section className="auth-card p-6 sm:p-8 rise" style={{ animationDelay: '.08s' }}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div
                className="flex items-center gap-2 font-bold text-lg"
                style={{ color: 'var(--auth-text, #111827)' }}
              >
                <ShieldCheck size={20} color="#7C3AED" />{' '}
                {tab === 'login' ? t('secureLogin') : t('createAccount')}
              </div>
              <div className="flex items-center gap-2">
                <LanguageSelect lang={language} onChange={onLanguageChange} />
                <button
                  type="button"
                  onClick={onToggleDark}
                  aria-label="Switch colour theme"
                  title="Switch colour theme"
                  className="auth-lang-btn btn !p-2.5 flex items-center justify-center"
                >
                  {dark ? <Sun size={16} /> : <Moon size={16} />}
                </button>
              </div>
            </div>

            <div
              className="grid grid-cols-2 gap-2 mt-5 p-1.5 rounded-2xl"
              style={{
                background: 'var(--auth-tab-bg, #F3F4F6)',
                border: '1px solid var(--auth-tab-border, #E5E7EB)',
              }}
              role="tablist"
              aria-label="Login or sign up"
            >
              {(['login', 'signup'] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={tab === item}
                  className="py-3 rounded-xl text-[14px] font-bold"
                  style={
                    tab === item
                      ? { background: 'linear-gradient(90deg,#7C3AED,#2563EB)', color: '#fff' }
                      : { color: 'var(--auth-muted, #6B7280)' }
                  }
                  onClick={() => {
                    setTab(item);
                    setError('');
                  }}
                >
                  {item === 'login' ? t('login') : t('signUp')}
                </button>
              ))}
            </div>

            <div
              className="mt-5 rounded-2xl px-4 py-3 text-[13.5px] font-bold text-white"
              style={{ background: 'linear-gradient(90deg,#7C3AED,#2563EB,#06B6D4)' }}
            >
              {tab === 'login' ? t('businessLogin') : t('createYourAccount')}
            </div>

            <div className="auth-pagination" aria-label={tab === 'login' ? 'Page 1 of 3' : 'Page 2 of 3'}>
              {[0, 1, 2].map((idx) => (
                <span
                  key={idx}
                  className={`auth-page-dot ${
                    (tab === 'login' && idx === 0) || (tab === 'signup' && idx === 1)
                      ? 'active'
                      : ''
                  }`}
                />
              ))}
            </div>

          {tab === 'login' && (
            <form className="mt-6 space-y-4" onSubmit={handleLogin}>
              <div>
                <label className="lbl" htmlFor="email">
                  {t('email')}
                </label>
                <input
                  id="email"
                  type="email"
                  className="input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@yourbusiness.in"
                />
              </div>
              <div>
                <label className="lbl" htmlFor="pass">
                  {t('password')}
                </label>
                <input
                  id="pass"
                  type="password"
                  className="input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
              {error && (
                <div role="alert" className="text-sm font-semibold" style={{ color: '#DC2626' }}>
                  {error}
                </div>
              )}
              <button
                type="submit"
                className="btn btn-grad w-full !py-3.5 !text-[15px]"
                disabled={submitting}
              >
                {submitting ? 'Signing in...' : t('loginTo')} <ArrowRight size={17} />
              </button>
              <button
                type="button"
                className="btn w-full"
                onClick={() => {
                  setTab('signup');
                  setError('');
                }}
              >
                Don't have an account? {t('signUp')}
              </button>
            </form>
          )}

          {tab === 'signup' && (
            <form className="mt-6 space-y-4" onSubmit={handleSignup}>
              <div>
                <label className="lbl" htmlFor="su-biz">
                  Brand Name *
                </label>
                <input
                  id="su-biz"
                  className="input"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="e.g. ABC Store"
                />
              </div>
              <div>
                <label className="lbl" htmlFor="su-name">
                  Owner Name *
                </label>
                <input
                  id="su-name"
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full name"
                />
              </div>
              <div>
                <label className="lbl" htmlFor="su-mobile">
                  Phone Number *
                </label>
                <input
                  id="su-mobile"
                  className="input"
                  inputMode="tel"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="98XXXXXXXX"
                />
              </div>
              <div>
                <label className="lbl" htmlFor="su-email">
                  Email Address *
                </label>
                <input
                  id="su-email"
                  type="email"
                  className="input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@yourbusiness.in"
                />
              </div>
              <div>
                <label className="lbl" htmlFor="su-address">
                  Address *
                </label>
                <input
                  id="su-address"
                  className="input"
                  value={address}
                  onChange={(e) => {
                    setAddress(e.target.value);
                    if (fieldErrors.address) setFieldErrors((prev) => ({ ...prev, address: undefined }));
                  }}
                  placeholder="Enter complete address"
                />
                {fieldErrors.address && (
                  <div className="text-xs font-semibold mt-1" style={{ color: '#DC2626' }}>
                    {fieldErrors.address}
                  </div>
                )}
              </div>
              <div>
                <label className="lbl" htmlFor="su-state">
                  State *
                </label>
                <select
                  id="su-state"
                  className="input"
                  value={state}
                  onChange={(e) => {
                    setState(e.target.value);
                    if (fieldErrors.state) setFieldErrors((prev) => ({ ...prev, state: undefined }));
                  }}
                >
                  <option value="">Select State</option>
                  {INDIAN_STATES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
                {fieldErrors.state && (
                  <div className="text-xs font-semibold mt-1" style={{ color: '#DC2626' }}>
                    {fieldErrors.state}
                  </div>
                )}
              </div>
              <div>
                <label className="lbl" htmlFor="su-currency">
                  Currency *
                </label>
                <select
                  id="su-currency"
                  className="input"
                  value={currency}
                  onChange={(e) => {
                    setCurrency(e.target.value);
                    if (fieldErrors.currency) setFieldErrors((prev) => ({ ...prev, currency: undefined }));
                  }}
                >
                  <option value="">Select Currency</option>
                  <option value="₹">₹ Rupee (INR)</option>
                  <option value="$">$ Dollar (USD)</option>
                </select>
                {fieldErrors.currency && (
                  <div className="text-xs font-semibold mt-1" style={{ color: '#DC2626' }}>
                    {fieldErrors.currency}
                  </div>
                )}
              </div>
              <label className="flex items-start gap-2 text-[13px] font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="mt-1 w-4 h-4 shrink-0"
                />
                I agree to the Terms and Conditions
              </label>
              {error && (
                <div role="alert" className="text-sm font-semibold" style={{ color: '#DC2626' }}>
                  {error}
                </div>
              )}
              {success && (
                <div role="status" className="text-sm font-semibold" style={{ color: '#16A34A' }}>
                  {success}
                </div>
              )}
              <button
                type="submit"
                className="btn btn-grad w-full !py-3.5 !text-[15px]"
              >
                Continue <ArrowRight size={17} />
              </button>
              <button
                type="button"
                className="btn w-full"
                onClick={() => {
                  setTab('login');
                  setError('');
                }}
              >
                Already have an account? {t('login')}
              </button>
            </form>
          )}
        </section>
        </div>
      </div>
    </div>
  );
}
