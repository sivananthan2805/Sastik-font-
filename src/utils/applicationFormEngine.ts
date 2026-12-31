import { fetchApiWithFallback } from './androidBridge';
import { StructuredDocBlock } from './paperOcrService';
import {
  buildRowPayload,
  FontRowPayload,
  translateBiDirectional,
} from './tamilFontEngine';
import { DEATH_AND_POSTMORTEM_TEMPLATES } from './deathAndPostmortemTemplates';
import { EL_SURRENDER_PDF_TEMPLATES } from './elSurrenderTemplates';
import { POLICE_PASSPORT_TEMPLATE } from './policePassportTemplate';
import { WASHERMENPET_PDF_TEMPLATES_PART1 } from './washermenpetFormsTemplatesPart1';
import { WASHERMENPET_PDF_TEMPLATES_PART2 } from './washermenpetFormsTemplatesPart2';

export interface UserFormProfile {
  station: string;
  crimeNo: string;
  sections: string;
  accusedName: string;
  officerName: string;
  officerRank: string;
  place: string;
}

export const EMPTY_USER_PROFILE: UserFormProfile = {
  station: '',
  crimeNo: '',
  sections: '',
  accusedName: '',
  officerName: '',
  officerRank: '',
  place: '',
};

const PROFILE_STORAGE_KEY = 'tmf_police_form_profile_v1';

export function loadUserFormProfile(): UserFormProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return EMPTY_USER_PROFILE;
    return { ...EMPTY_USER_PROFILE, ...(JSON.parse(raw) as Partial<UserFormProfile>) };
  } catch {
    return EMPTY_USER_PROFILE;
  }
}

export function saveUserFormProfile(profile: UserFormProfile): void {
  localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
}

export type FormFieldType = 'text' | 'textarea' | 'date' | 'phone';
export type FormProfileHint =
  | 'station'
  | 'crimeNo'
  | 'sections'
  | 'accusedName'
  | 'officerName'
  | 'officerRank'
  | 'place'
  | 'date'
  | '';

export interface ApplicationField {
  key: string;
  labelTamil: string;
  labelEnglish: string;
  fieldType: FormFieldType;
  placeholder: string;
  defaultValue: string;
  defaultEnglish?: string;
  profileHint: FormProfileHint;
}

export interface ApplicationTemplate {
  id: string;
  categoryLabel: string;
  formTitleTamil: string;
  formTitleEnglish: string;
  isScanned?: boolean;
  sourceType?: 'image' | 'pdf' | 'word' | 'manual' | 'combined';
  fields: ApplicationField[];
  templateBlocks: StructuredDocBlock[];
}

const CUSTOM_TEMPLATES_STORAGE_KEY = 'tmf_custom_app_templates_v2';

export function loadCustomTemplates(): ApplicationTemplate[] {
  try {
    const raw = localStorage.getItem(CUSTOM_TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? (parsed as ApplicationTemplate[]).filter(
          (t) => t && typeof t.id === 'string' && Array.isArray(t.fields) && Array.isArray(t.templateBlocks)
        )
      : [];
  } catch {
    return [];
  }
}

export function saveCustomTemplates(templates: ApplicationTemplate[]): void {
  try {
    localStorage.setItem(CUSTOM_TEMPLATES_STORAGE_KEY, JSON.stringify(templates));
  } catch {
    // ignore storage quota errors
  }
}

const HIDDEN_BUILTIN_TEMPLATES_STORAGE_KEY = 'tmf_hidden_builtin_templates_v1';

export function loadHiddenBuiltinTemplateIds(): string[] {
  try {
    const raw = localStorage.getItem(HIDDEN_BUILTIN_TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveHiddenBuiltinTemplateIds(ids: string[]): void {
  try {
    localStorage.setItem(HIDDEN_BUILTIN_TEMPLATES_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage quota errors
  }
}

const EDITED_BUILTIN_TEMPLATES_STORAGE_KEY = 'tmf_edited_builtin_templates_v1';

export function loadEditedBuiltinTemplates(): Record<string, ApplicationTemplate> {
  try {
    const raw = localStorage.getItem(EDITED_BUILTIN_TEMPLATES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, ApplicationTemplate>)
      : {};
  } catch {
    return {};
  }
}

export function saveEditedBuiltinTemplates(map: Record<string, ApplicationTemplate>): void {
  try {
    localStorage.setItem(EDITED_BUILTIN_TEMPLATES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

const EL_LEAVE_SIVA_FIELDS: ApplicationField[] = [
  {
    key: 'sender_name_rank_no',
    labelTamil: '1. அனுப்புநர் பெயர், பதவி & எண்',
    labelEnglish: '1. Sender Name, Rank & No',
    fieldType: 'text',
    placeholder: 'எ.கா: குமார் (மு.கா.எண். 65306)',
    defaultValue: 'குமார் (மு.கா.எண். 65306)',
    defaultEnglish: 'Kumar (PC No. 65306)',
    profileHint: 'officerName',
  },
  {
    key: 'sender_station_address',
    labelTamil: '2. அனுப்புநர் காவல் நிலையம் & முகவரி',
    labelEnglish: '2. Sender Police Station & Address',
    fieldType: 'textarea',
    placeholder: 'காவல் நிலையம், பகுதி, நகரம்',
    defaultValue: 'எச்.1 வண்ணாரப்பேட்டை கா.நி,\nவண்ணாரப்பேட்டை,\nசென்னை 21.',
    defaultEnglish: 'H-1 Washermenpet P.S.,\nWashermenpet,\nChennai - 21.',
    profileHint: 'station',
  },
  {
    key: 'recipient_address',
    labelTamil: '3. பெறுநர் முகவரி (முதல் வரி Bold)',
    labelEnglish: '3. Recipient Address (first line bold)',
    fieldType: 'textarea',
    placeholder: 'அதிகாரி பெயர் மற்றும் முகவரி',
    defaultValue: 'கனம் காவல் இணை ஆணையாளர் அவர்கள்,\nவடக்கு மண்டலம்\nதண்டையார்பேட்டை,\nசென்னை 81.',
    defaultEnglish: 'The Joint Commissioner of Police,\nNorth Zone,\nTondiarpet,\nChennai - 81.',
    profileHint: '',
  },
  {
    key: 'designation_role',
    labelTamil: '4. பணிபுரியும் பதவி',
    labelEnglish: '4. Working Designation',
    fieldType: 'text',
    placeholder: 'எ.கா: முதல் நிலை காவலராக',
    defaultValue: 'முதல் நிலை காவலராக',
    defaultEnglish: 'Grade-I Police Constable',
    profileHint: 'officerRank',
  },
  {
    key: 'leave_reason',
    labelTamil: '5. விடுப்புக்கான காரணம்',
    labelEnglish: '5. Reason for Leave',
    fieldType: 'textarea',
    placeholder: 'எ.கா: எனது பூர்வீக வீட்டை மராமத்து பணி செய்யவேண்டியுள்ளதால்',
    defaultValue: 'எனது பூர்வீக வீட்டை மராமத்து பணி செய்யவேண்டியுள்ளதால்',
    defaultEnglish: 'I need to carry out renovation work at my ancestral house',
    profileHint: '',
  },
  {
    key: 'pre_from_date',
    labelTamil: '6. முன் அனுமதி தொடங்கும் தேதி',
    labelEnglish: '6. Pre-permission From Date',
    fieldType: 'date',
    placeholder: 'எ.கா: 09.01.2027',
    defaultValue: '09.01.2027',
    profileHint: '',
  },
  {
    key: 'pre_to_date',
    labelTamil: '7. முன் அனுமதி முடியும் தேதி',
    labelEnglish: '7. Pre-permission To Date',
    fieldType: 'date',
    placeholder: 'எ.கா: 10.01.2027',
    defaultValue: '10.01.2027',
    profileHint: '',
  },
  {
    key: 'pre_days',
    labelTamil: '8. முன் அனுமதி நாட்கள்',
    labelEnglish: '8. Pre-permission Days',
    fieldType: 'text',
    placeholder: 'எ.கா: 2',
    defaultValue: '2',
    profileHint: '',
  },
  {
    key: 'el_from_date',
    labelTamil: '9. ஈட்டிய விடுப்பு தொடங்கும் தேதி',
    labelEnglish: '9. Earned Leave From Date',
    fieldType: 'date',
    placeholder: 'எ.கா: 11.01.2027',
    defaultValue: '11.01.2027',
    profileHint: '',
  },
  {
    key: 'el_to_date',
    labelTamil: '10. ஈட்டிய விடுப்பு முடியும் தேதி',
    labelEnglish: '10. Earned Leave To Date',
    fieldType: 'date',
    placeholder: 'எ.கா: 25.01.2027',
    defaultValue: '25.01.2027',
    profileHint: '',
  },
  {
    key: 'post_date',
    labelTamil: '11. பின் அனுமதி விடுப்பு தேதி',
    labelEnglish: '11. Post-permission Leave Date',
    fieldType: 'date',
    placeholder: 'எ.கா: 26.01.2027',
    defaultValue: '26.01.2027',
    profileHint: '',
  },
  {
    key: 'total_days',
    labelTamil: '12. மொத்த நாட்கள்',
    labelEnglish: '12. Total Days Breakdown',
    fieldType: 'text',
    placeholder: 'எ.கா: 2+15+1=18',
    defaultValue: '2+15+1=18',
    profileHint: '',
  },
];

const EL_LEAVE_SIVA_BLOCKS: StructuredDocBlock[] = [
  {
    blockType: 'paragraph',
    align: 'left',
    tamilText: 'அனுப்புநர்',
    englishText: 'From',
  },
  {
    blockType: 'paragraph',
    align: 'left',
    indentLevel: 1,
    tamilText: '{{sender_name_rank_no}}\n{{sender_station_address}}',
    englishText: '{{sender_name_rank_no}}\n{{sender_station_address}}',
  },
  {
    blockType: 'paragraph',
    align: 'left',
    tamilText: 'பெறுநர்',
    englishText: 'To',
  },
  {
    blockType: 'paragraph',
    align: 'left',
    indentLevel: 1,
    firstLineBold: true,
    tamilText: '{{recipient_address}}',
    englishText: '{{recipient_address}}',
  },
  {
    blockType: 'paragraph',
    align: 'center',
    tamilText: 'பொருள்- ஈட்டிய விடுப்பு வேண்டுதல் தொடர்பாக.\n***********',
    englishText: 'Sub: Request for Earned Leave - Reg.\n***********',
  },
  {
    blockType: 'paragraph',
    align: 'left',
    tamilText: 'அய்யா,',
    englishText: 'Sir,',
  },
  {
    blockType: 'paragraph',
    align: 'left',
    firstLineIndent: true,
    justify: true,
    tamilText:
      'நான் மேற்கண்ட காவல் நிலையத்தில் {{designation_role}} பணிபுரிந்து வருகிறேன். {{leave_reason}}, {{pre_from_date}} முதல் {{pre_to_date}} ஆகிய {{pre_days}} நாட்கள் முன் அனுமதி விடுப்பும், {{el_from_date}} ம் தேதி முதல் {{el_to_date}} ம் தேதி வரை ஈட்டிய விடுப்பும் {{post_date}} ம் தேதி பின் அனுமதி விடுப்புமாக மொத்தம் {{total_days}} நாட்கள் ஈட்டிய விடுப்பு அளித்து உதவுமாறு கனம் அய்யா அவர்களை பணிவுடன் கேட்டுக்கொள்கிறேன்.',
    englishText:
      'I am working as {{designation_role}} in the above-mentioned Police Station. Since {{leave_reason}}, I humbly request you to kindly grant me Earned Leave with pre-permission from {{pre_from_date}} to {{pre_to_date}} ({{pre_days}} days), Earned Leave from {{el_from_date}} to {{el_to_date}}, and post-permission on {{post_date}}, totaling {{total_days}} days.',
  },
  {
    blockType: 'paragraph',
    align: 'left',
    tamilText: '',
    englishText: '',
    rightTamilText: 'இப்படிக்கு\nதங்கள் உண்மையுள்ள காவலர்\n\n\n({{sender_name_rank_no}})',
    rightEnglishText: 'Yours faithfully,\n\n\n({{sender_name_rank_no}})',
    rightAlign: 'center',
  },
];

const ARREST_CARD_58_FIELDS: ApplicationField[] = [
  {
    key: 'fir_ps_offence',
    labelTamil: '1. மு.த.அ. எண் / கா.நி & சட்டப்பிரிவுகள்',
    labelEnglish: '1. FIR. NO/PS Offence',
    fieldType: 'textarea',
    placeholder: 'H1. PS.Cr. NO:272/2024\nU/S, 341, 294(b), 323, 324, 506(2) IPC',
    defaultValue: 'H1 கா.நி. குற்ற எண்: 272/2024\nச.பி. 341, 294(b), 323, 324, 506(2) IPC',
    defaultEnglish: 'H1. PS.Cr. NO:272/2024\nU/S, 341, 294(b), 323, 324, 506(2) IPC',
    profileHint: 'crimeNo',
  },
  {
    key: 'date_of_commission',
    labelTamil: '2. குற்றம் நடந்த தேதி & நேரம்',
    labelEnglish: '2. Date of Commission',
    fieldType: 'text',
    placeholder: '28.04.2024 AT 22.00 Hrs.',
    defaultValue: '28.04.2024 இரவு 22.00 மணி.',
    defaultEnglish: '28.04.2024 AT 22.00 Hrs.',
    profileHint: '',
  },
  {
    key: 'arrested_person_name',
    labelTamil: '3. கைது செய்யப்பட்ட நபரின் பெயர் & முகவரி',
    labelEnglish: '3. Name of the person arrested',
    fieldType: 'textarea',
    placeholder: 'A-2) வடிவேல், ஆ/வ.39, த/பெ. சேகர், எண்: 54, DBK தெரு...',
    defaultValue: 'A-2) வடிவேல் ஆ/வ.39,\nத/பெ. சேகர், எண்: 54, DBK தெரு,\nபழைய வண்ணாரப்பேட்டை, சென்னை-21',
    defaultEnglish: 'A-2) Vadivel M/a.39,\nS/o. Sekar, No: 54, DBK St,\nOld Washermenpet, Chennai-21',
    profileHint: 'accusedName',
  },
  {
    key: 'custody_details',
    labelTamil: '4. எப்போது, யாரால் காவலில் எடுக்கப்பட்டது & நிலைய தூரம்',
    labelEnglish: '4. Taken in to custody, when and by whom Distance from Station.',
    fieldType: 'textarea',
    placeholder: 'தேதி, நேரம், இடம், கைது செய்த அதிகாரி & தூரம்',
    defaultValue:
      '01.05.2024 அன்று காலை 10.00 மணிக்கு கண்ணன் ரவுண்டானா பேருந்து நிறுத்தம் அருகில்\nK. ராஜலட்சுமி, உதவி ஆய்வாளர், H1 கா.நி. அவர்களால் கைது செய்யப்பட்டது.\nகாவல் நிலையத்திலிருந்து 1.0 கி.மீ. வடமேற்கு.',
    defaultEnglish:
      '01.05.2024 at 10.00 Hrs Kannan Roundana Bus Stop near\nArrested by K. Rajalakshmi, Sub Inspector of Police H1.\nP.S.@ 1.0 k.m. North West.',
    profileHint: '',
  },
  {
    key: 'brought_to_station',
    labelTamil: '5. காவல் நிலையம் அழைத்து வரப்பட்ட தேதி & நேரம்',
    labelEnglish: '5. Date & Hour of brought to Station',
    fieldType: 'text',
    placeholder: '01.05.2024 AT 11.30 Hrs',
    defaultValue: '01.05.2024 காலை 11.30 மணி',
    defaultEnglish: '01.05.2024 AT 11.30 Hrs',
    profileHint: '',
  },
  {
    key: 'disposal_details',
    labelTamil: '6. நடவடிக்கை எடுத்த விதம், தேதி & நேரம்',
    labelEnglish: '6. How disposed of with Date & Hour of disposed',
    fieldType: 'text',
    placeholder: '01.05.2024 Send to Remand',
    defaultValue: '01.05.2024 நீதிமன்றக் காவலுக்கு அனுப்பப்பட்டது',
    defaultEnglish: '01.05.2024 Send to Remand',
    profileHint: '',
  },
  {
    key: 'officer_sign_block',
    labelTamil: '7. அதிகாரி பதவி & காவல் நிலையம் (கையொப்பப் பகுதி)',
    labelEnglish: '7. Officer Rank & Police Station (Signature Block)',
    fieldType: 'textarea',
    placeholder: 'SUB INSPECTOR OF POLICE,\nH1. WASHERMENPET POLICE STATION,\nCHENNAI-21.',
    defaultValue: 'உதவி ஆய்வாளர்,\nH1. வண்ணாரப்பேட்டை காவல் நிலையம்,\nசென்னை-21.',
    defaultEnglish: 'SUB INSPECTOR OF POLICE,\nH1. WASHERMENPET POLICE STATION,\nCHENNAI-21.',
    profileHint: '',
  },
];

const ARREST_CARD_58_BLOCKS: StructuredDocBlock[] = [
  {
    blockType: 'title',
    align: 'center',
    bold: true,
    underline: true,
    tamilText: 'குற்றவியல் நடைமுறைச் சட்டம் பிரிவு 58-ன் கீழ் கைது அட்டை',
    englishText: 'Arrest Card Under Section 58 CrPC',
  },
  {
    blockType: 'table',
    align: 'left',
    tamilText: '',
    englishText: '',
    tableDisableZebra: true,
    tableColWidthsPct: [7, 36, 57],
    tableColAligns: ['center', 'left', 'left'],
    tableHeadersTamil: [],
    tableHeadersEnglish: [],
    tableRowsTamil: [
      ['1', 'மு.த.அ. எண் / கா.நி & குற்றப்பிரிவு', '{{fir_ps_offence}}'],
      ['2', 'குற்றம் நடந்த தேதி & நேரம்', '{{date_of_commission}}'],
      ['3', 'கைது செய்யப்பட்ட நபரின் பெயர்', '{{arrested_person_name}}'],
      ['4', 'எப்போது, யாரால் காவலில் எடுக்கப்பட்டது & காவல் நிலையத்திலிருந்து தூரம்', '{{custody_details}}'],
      ['5', 'காவல் நிலையம் அழைத்து வரப்பட்ட தேதி & நேரம்', '{{brought_to_station}}'],
      ['6', 'நடவடிக்கை எடுத்த விதம், தேதி & நேரம்', '{{disposal_details}}'],
    ],
    tableRowsEnglish: [
      ['1', 'FIR. NO/PS Offence', '{{fir_ps_offence}}'],
      ['2', 'Date of Commission', '{{date_of_commission}}'],
      ['3', 'Name of the person arrested', '{{arrested_person_name}}'],
      ['4', 'Taken in to custody, when and by whom Distance from Station.', '{{custody_details}}'],
      ['5', 'Date & Hour of brought to Station', '{{brought_to_station}}'],
      ['6', 'How disposed of with Date & Hour of disposed', '{{disposal_details}}'],
    ],
  },
  {
    blockType: 'paragraph',
    align: 'left',
    tamilText: '',
    englishText: '',
    rightTamilText: '\n\n\n{{officer_sign_block}}',
    rightEnglishText: '\n\n\n{{officer_sign_block}}',
    rightAlign: 'center',
  },
];

const ARREST_MEMO_FIELDS: ApplicationField[] = [
  {
    key: 'memo_1_person',
    labelTamil: '1. கைது செய்யப்பட்ட நபரின் பெயர் மற்றும் முகவரி',
    labelEnglish: '1. Name and Address of the Arrested Person',
    fieldType: 'textarea',
    placeholder: 'பெயர், வயது, தந்தை பெயர், முழு முகவரி',
    defaultValue: 'A2) வடிவேல் அ/வ 39, S/o. சேகர், NO: 54, DBK தெரு, பழைய வண்ணாரப்பேட்டை, சென்னை-21',
    defaultEnglish: 'A2) Vadivel M/a 39, S/o. Sekar, No: 54, DBK Street, Old Washermenpet, Chennai-21',
    profileHint: 'accusedName',
  },
  {
    key: 'memo_2_case_nature',
    labelTamil: '2. வழக்கின் தன்மை மற்றும் குற்ற எண்',
    labelEnglish: '2. Nature of Case and Crime Number',
    fieldType: 'text',
    placeholder: 'H1 Cr No: 272/2024',
    defaultValue: 'H1 Cr No: 272/2024',
    defaultEnglish: 'H1 Cr No: 272/2024',
    profileHint: 'crimeNo',
  },
  {
    key: 'memo_3_sections',
    labelTamil: '3. சட்டப் பிரிவுகள்',
    labelEnglish: '3. Sections of Law',
    fieldType: 'text',
    placeholder: 'U/s 341, 294(b), 323, 324, 506(2) IPC',
    defaultValue: 'U/s 341, 294(b), 323, 324, 506(2) IPC',
    defaultEnglish: 'U/s 341, 294(b), 323, 324, 506(2) IPC',
    profileHint: 'sections',
  },
  {
    key: 'memo_4_grounds',
    labelTamil: '4. குற்றம் பற்றிய விவரங்கள் / கைது காரணங்கள்',
    labelEnglish: '4. Particulars of Offence / Grounds of Arrest',
    fieldType: 'text',
    placeholder: 'மேலே கண்ட குற்ற வழக்கிற்காக',
    defaultValue: 'மேலே கண்ட குற்ற வழக்கிற்காக',
    defaultEnglish: 'For the above-mentioned criminal case',
    profileHint: '',
  },
  {
    key: 'memo_5_place',
    labelTamil: '5. கைது செய்யப்பட்ட இடம்',
    labelEnglish: '5. Place of Arrest',
    fieldType: 'text',
    placeholder: 'கைது செய்யப்பட்ட இடம்',
    defaultValue: 'கண்ணன் ரவுண்டானா பஸ் ஸ்டாப் அருகில்',
    defaultEnglish: 'Near Kannan Roundana Bus Stop',
    profileHint: 'place',
  },
  {
    key: 'memo_6_time_date',
    labelTamil: '6. கைது செய்யப்பட்ட நேரம் மற்றும் நாள்',
    labelEnglish: '6. Time and Date of Arrest',
    fieldType: 'text',
    placeholder: '01.05.2024 at 10.00 Hrs',
    defaultValue: '01.05.2024 காலை 10.00 மணி',
    defaultEnglish: '01.05.2024 at 10.00 Hrs',
    profileHint: '',
  },
  {
    key: 'memo_7_custody_place',
    labelTamil: '7. காவல் படுத்தப்பட்ட இடம்',
    labelEnglish: '7. Place of Detention / Custody',
    fieldType: 'text',
    placeholder: 'H1 வண்ணாரப்பேட்டை கா.நி',
    defaultValue: 'H1 வண்ணாரப்பேட்டை கா.நி',
    defaultEnglish: 'H1 Washermenpet P.S.',
    profileHint: 'station',
  },
  {
    key: 'memo_8_seized_items',
    labelTamil: '8. பறிமுதல் செய்யப்பட்ட ஆயுதங்கள் & பிற பொருட்கள்',
    labelEnglish: '8. Weapons and Other Articles Seized (Cr.PC 52)',
    fieldType: 'text',
    placeholder: '- இல்லை -',
    defaultValue: '- இல்லை -',
    defaultEnglish: '- Nil -',
    profileHint: '',
  },
  {
    key: 'memo_9_injuries',
    labelTamil: '9. உடலில் காணப்பட்ட காயங்கள் பற்றிய விவரங்கள்',
    labelEnglish: '9. Details of Major or Minor Injuries Found on Body',
    fieldType: 'text',
    placeholder: '- இல்லை -',
    defaultValue: '- இல்லை -',
    defaultEnglish: '- Nil -',
    profileHint: '',
  },
  {
    key: 'memo_10_illness',
    labelTamil: '10. கடுமையான நோய் பாதிப்பு விவரங்கள்',
    labelEnglish: '10. Details of Any Serious Illness',
    fieldType: 'text',
    placeholder: 'வலிப்பு நோய் உள்ளதாக தெரிவித்தார் / இல்லை',
    defaultValue: 'வலிப்பு நோய் உள்ளதாக தெரிவித்தார்',
    defaultEnglish: 'Stated that he suffers from epilepsy',
    profileHint: '',
  },
  {
    key: 'memo_11_medical',
    labelTamil: '11. மருத்துவ சிகிச்சைக்கு அனுப்பப்பட்ட விவரம்',
    labelEnglish: '11. Whether Sent for Medical Examination',
    fieldType: 'text',
    placeholder: 'அனுப்பப்படும்',
    defaultValue: 'அனுப்பப்படும்',
    defaultEnglish: 'Will be sent',
    profileHint: '',
  },
  {
    key: 'memo_12_intimation',
    labelTamil: '12. நண்பர் / உறவினருக்குத் தகவல் தெரிவிக்கப்பட்ட விவரம்',
    labelEnglish: '12. Intimation Given to Friend / Relative',
    fieldType: 'textarea',
    placeholder: 'தகவல் தெரிவிக்கப்பட்டவர் பெயர் மற்றும் முகவரி',
    defaultValue:
      'எதிரியின் மனைவி V. குப்பம்மாள், வ/வ 42, க/பெ வடிவேல், No: 54, D.B.K. St., பழைய வண்ணாரப்பேட்டை, செ-21',
    defaultEnglish:
      'Wife of Accused: V. Kuppammal, F/a 42, W/o Vadivel, No: 54, D.B.K. St., Old Washermenpet, Chennai-21',
    profileHint: '',
  },
  {
    key: 'accused_sign_name',
    labelTamil: '13. கைது செய்யப்பட்டவர் பெயர் (கையொப்பம்)',
    labelEnglish: '13. Arrested Person Name (Signature)',
    fieldType: 'text',
    placeholder: 'வடிவேல்',
    defaultValue: 'வடிவேல்',
    defaultEnglish: 'Vadivel',
    profileHint: '',
  },
  {
    key: 'witness_name',
    labelTamil: '14. சாட்சி பெயர் (கையொப்பம்)',
    labelEnglish: '14. Witness Name (Signature)',
    fieldType: 'text',
    placeholder: 'V. குப்பம்மாள்',
    defaultValue: 'V. குப்பம்மாள்',
    defaultEnglish: 'V. Kuppammal',
    profileHint: '',
  },
  {
    key: 'officer_name',
    labelTamil: '15. கைது செய்த அதிகாரி பெயர்',
    labelEnglish: '15. Arresting Officer Name',
    fieldType: 'text',
    placeholder: 'K. ராஜலட்சுமி',
    defaultValue: 'K. ராஜலட்சுமி',
    defaultEnglish: 'K. Rajalakshmi',
    profileHint: 'officerName',
  },
  {
    key: 'officer_rank',
    labelTamil: '16. கைது செய்த அதிகாரி பதவி',
    labelEnglish: '16. Arresting Officer Rank',
    fieldType: 'text',
    placeholder: 'உதவி ஆய்வாளர் (சட்டம் & ஒழுங்கு)',
    defaultValue: 'உதவி ஆய்வாளர் (சட்டம் & ஒழுங்கு)',
    defaultEnglish: 'Sub Inspector of Police (Law & Order)',
    profileHint: 'officerRank',
  },
  {
    key: 'station_address',
    labelTamil: '17. காவல் நிலைய முகவரி',
    labelEnglish: '17. Police Station Address',
    fieldType: 'textarea',
    placeholder: 'H-1, வண்ணாரப்பேட்டை (கா.நி.)\nசென்னை - 600 021',
    defaultValue: 'H-1, வண்ணாரப்பேட்டை (கா.நி.)\nசென்னை - 600 021',
    defaultEnglish: 'H-1, Washermenpet P.S.\nChennai - 600 021',
    profileHint: '',
  },
];

const ARREST_MEMO_BLOCKS: StructuredDocBlock[] = [
  {
    blockType: 'title',
    align: 'center',
    bold: true,
    tamilText: 'கைது குறிப்பாணை',
    englishText: 'ARREST MEMO',
  },
  {
    blockType: 'paragraph',
    align: 'left',
    firstLineIndent: true,
    justify: true,
    tamilText:
      '(ரிட் மனுக்கள் குற்றவியல் எண். 539/1986 மற்றும் 592/1987 ஆகியவை சம்பந்தப்பட்ட வழக்குகளில் உச்சநீதிமன்றம் அளித்துள்ள தீர்ப்புகளின் அடிப்படையில் வரையறை செய்யப்பட்டுள்ள கீழ்க்கண்ட தகவல்கள் தயார் செய்யப்பட்டு கைது செய்யப்பட்ட நபரிடம் சார்வு செய்யப்பட வேண்டும்.)',
    englishText:
      "(The following information, formulated in accordance with the directions of the Hon'ble Supreme Court in Writ Petition (Criminal) Nos. 539/1986 and 592/1987, shall be prepared and served upon the arrested person.)",
  },
  {
    blockType: 'table',
    align: 'left',
    tamilText: '',
    englishText: '',
    tableNoBorder: true,
    tableDisableZebra: true,
    tableColWidthsPct: [6, 46, 3, 45],
    tableColAligns: ['left', 'left', 'center', 'left'],
    tableHeadersTamil: [],
    tableHeadersEnglish: [],
    tableRowsTamil: [
      ['1.', 'கைது செய்யப்பட்ட நபரின் பெயர் மற்றும் முகவரி', ':', '{{memo_1_person}}'],
      ['2.', 'வழக்கின் தன்மை மற்றும் அது குறித்த விவரங்கள் (குற்ற எண் தேவைப்பட்டால்)', ':', '{{memo_2_case_nature}}'],
      ['3.', 'சட்டப் பிரிவுகள்', ':', '{{memo_3_sections}}'],
      ['4.', 'குற்றம் பற்றிய விவரங்கள் / கைது செய்யப்பட்டதற்கான காரணங்கள் (கு.ந.ச பிரிவு 50 மற்றும் 662(1))', ':', '{{memo_4_grounds}}'],
      ['5.', 'கைது செய்யப்பட்ட இடம்', ':', '{{memo_5_place}}'],
      ['6.', 'கைது செய்யப்பட்ட நேரம் மற்றும் நாள்', ':', '{{memo_6_time_date}}'],
      ['7.', 'காவல் படுத்தப்பட்ட இடம் (காவல் நிலையம் / விசாரணை மையம் / காவல் படுத்தப்படும் பிற இடம்)', ':', '{{memo_7_custody_place}}'],
      ['8.', 'கைது செய்யப்பட்ட நபரிடமிருந்து / அவர் இருப்பிடத்திலிருந்து பறிமுதல் செய்யப்பட்ட ஆயுதங்கள் மற்றும் பிற பொருட்கள் (கு.ந.ச. 52)', ':', '{{memo_8_seized_items}}'],
      ['9.', 'கைது செய்யப்பட்ட நபரின் உடலில் காணப்பட்ட பெரிய அளவிலான அல்லது சிறிய அளவிலான காயங்கள் பற்றிய விவரங்கள்', ':', '{{memo_9_injuries}}'],
      ['10.', 'கைது செய்யப்பட்ட நபர் வேறு ஏதேனும் கடுமையான நோயினால் பாதிக்கப்பட்டு இருக்கிறாரா என்பது பற்றிய விவரங்கள் (கைது செய்யப்பட்டவரிடம் கேட்டுப் பெற்றிட வேண்டும்)', ':', '{{memo_10_illness}}'],
      ['11.', 'கைது செய்யப்பட்ட நபர் மருத்துவ சிகிச்சைக்காக அனுப்பி வைக்கப்பட்டாரா இல்லையா என்பது பற்றிய விவரங்கள் (கு.ந.ச 53 மற்றும் 54 மற்றும் காவல் நிலை ஆணை எண் 667)', ':', '{{memo_11_medical}}'],
      ['12.', 'கைது செய்யப்பட்ட நபரின் கைது மற்றும் தடுப்புக் காவல் பற்றிய விவரங்களை அவரது நண்பர் அல்லது உறவினருக்குத் தெரிவிக்கப்பட்டால் அவ்வாறு தகவல் தெரிவிக்கப்பட்டவரது பெயர் மற்றும் முகவரி அவ்வாறு தெரிவிக்கப்படாவிட்டால் அதற்கான காரணம்', ':', '{{memo_12_intimation}}'],
    ],
    tableRowsEnglish: [
      ['1.', 'Name and address of the arrested person', ':', '{{memo_1_person}}'],
      ['2.', 'Nature of the case and details thereof (Crime No., if required)', ':', '{{memo_2_case_nature}}'],
      ['3.', 'Sections of law', ':', '{{memo_3_sections}}'],
      ['4.', 'Details of the offence / grounds for arrest (Cr.PC Section 50 and 662(1))', ':', '{{memo_4_grounds}}'],
      ['5.', 'Place of arrest', ':', '{{memo_5_place}}'],
      ['6.', 'Time and date of arrest', ':', '{{memo_6_time_date}}'],
      ['7.', 'Place of detention (Police Station / Interrogation Centre / Other place of detention)', ':', '{{memo_7_custody_place}}'],
      ['8.', 'Weapons and other articles seized from the arrested person / his premises (Cr.PC 52)', ':', '{{memo_8_seized_items}}'],
      ['9.', 'Details of major or minor injuries found on the body of the arrested person', ':', '{{memo_9_injuries}}'],
      ['10.', 'Details of whether the arrested person suffers from any serious illness (to be ascertained from the arrested person)', ':', '{{memo_10_illness}}'],
      ['11.', 'Details of whether the arrested person was sent for medical examination or not (Cr.PC 53 and 54 and PSO No. 667)', ':', '{{memo_11_medical}}'],
      ['12.', 'Name and address of the friend or relative informed about the arrest and detention of the arrested person; if not informed, the reason therefor', ':', '{{memo_12_intimation}}'],
    ],
  },
  {
    blockType: 'table',
    align: 'left',
    tamilText: '',
    englishText: '',
    tableNoBorder: true,
    tableDisableZebra: true,
    tableColWidthsPct: [29, 31, 40],
    tableColAligns: ['left', 'left', 'left'],
    tableHeadersTamil: [],
    tableHeadersEnglish: [],
    tableRowsTamil: [
      [
        'கைது செய்யப்பட்டவர்\n\n\n{{accused_sign_name}}',
        'சாட்சியின் கையெழுத்து\n\n\n{{witness_name}}',
        'கைது செய்த காவல் அதிகாரியின் கையெழுத்து\n\nபெயர் : {{officer_name}}\nபதவி : {{officer_rank}}\n{{station_address}}',
      ],
    ],
    tableRowsEnglish: [
      [
        'Arrested Person\n\n\n{{accused_sign_name}}',
        'Signature of Witness\n\n\n{{witness_name}}',
        'Signature of Arresting Police Officer\n\nName : {{officer_name}}\nRank : {{officer_rank}}\n{{station_address}}',
      ],
    ],
  },
];

const LIST_OF_DOCUMENTS_FIELDS: ApplicationField[] = [
  {
    key: 'station_crime_header',
    labelTamil: 'காவல் நிலையம் & குற்ற எண்',
    labelEnglish: 'Police Station & Crime No',
    fieldType: 'text',
    placeholder: 'H1 வண்ணாரப்பேட்டை கா.நி.குற்ற.எண்.272/2024',
    defaultValue: 'H1 வண்ணாரப்பேட்டை கா.நி.குற்ற.எண்.272/2024',
    defaultEnglish: 'H1 Washermenpet P.S. Cr.No.272/2024',
    profileHint: 'crimeNo',
  },
  {
    key: 'sections_line',
    labelTamil: 'சட்டப்பிரிவுகள்',
    labelEnglish: 'Sections of Law',
    fieldType: 'text',
    placeholder: '341,294(b),323,326,506(ii) IPC r/w 34 IPC',
    defaultValue: '341,294(b),323,326,506(ii) IPC r/w 34 IPC',
    defaultEnglish: '341,294(b),323,326,506(ii) IPC r/w 34 IPC',
    profileHint: 'sections',
  },
  {
    key: 'doc_1',
    labelTamil: '1. ஆவணம்',
    labelEnglish: '1. Document',
    fieldType: 'text',
    placeholder: 'சட்டப்பிரிவு மாற்றல் அறிக்கை',
    defaultValue: 'சட்டப்பிரிவு மாற்றல் அறிக்கை',
    defaultEnglish: 'Alteration Report',
    profileHint: '',
  },
  {
    key: 'doc_2',
    labelTamil: '2. ஆவணம்',
    labelEnglish: '2. Document',
    fieldType: 'text',
    placeholder: 'காவல் அறிக்கை',
    defaultValue: 'காவல் அறிக்கை',
    defaultEnglish: 'Police Report',
    profileHint: '',
  },
  {
    key: 'doc_3',
    labelTamil: '3. ஆவணம்',
    labelEnglish: '3. Document',
    fieldType: 'text',
    placeholder: 'சாட்சிகள் பட்டியல்',
    defaultValue: 'சாட்சிகள் பட்டியல்',
    defaultEnglish: 'List of Witnesses',
    profileHint: '',
  },
  {
    key: 'doc_4',
    labelTamil: '4. ஆவணம்',
    labelEnglish: '4. Document',
    fieldType: 'text',
    placeholder: 'புகார் வாக்குமூலம்',
    defaultValue: 'திரு. பன்னீர் செல்வம் என்பவரது புகார் வாக்கு மூலம்',
    defaultEnglish: 'Complaint Statement of Mr. Panneer Selvam',
    profileHint: '',
  },
  {
    key: 'doc_5',
    labelTamil: '5. ஆவணம்',
    labelEnglish: '5. Document',
    fieldType: 'text',
    placeholder: 'முதல் தகவல் அறிக்கை',
    defaultValue: 'முதல் தகவல் அறிக்கை',
    defaultEnglish: 'First Information Report (FIR)',
    profileHint: '',
  },
  {
    key: 'doc_6',
    labelTamil: '6. ஆவணம்',
    labelEnglish: '6. Document',
    fieldType: 'text',
    placeholder: 'மாதிரி வரைப்படம்',
    defaultValue: 'மாதிரி வரைப்படம்',
    defaultEnglish: 'Rough Sketch',
    profileHint: '',
  },
  {
    key: 'doc_7',
    labelTamil: '7. ஆவணம்',
    labelEnglish: '7. Document',
    fieldType: 'text',
    placeholder: 'பார்வை மகஜர்',
    defaultValue: 'பார்வை மகஜர்',
    defaultEnglish: 'Observation Mahazar',
    profileHint: '',
  },
  {
    key: 'doc_8',
    labelTamil: '8. ஆவணம்',
    labelEnglish: '8. Document',
    fieldType: 'text',
    placeholder: 'கைப்பற்றுதல் மகஜர்',
    defaultValue: 'கைப்பற்றுதல் மகஜர்',
    defaultEnglish: 'Seizure Mahazar',
    profileHint: '',
  },
  {
    key: 'doc_9',
    labelTamil: '9. ஆவணம்',
    labelEnglish: '9. Document',
    fieldType: 'text',
    placeholder: 'படிவம் -91',
    defaultValue: 'படிவம் -91',
    defaultEnglish: 'Form - 91',
    profileHint: '',
  },
  {
    key: 'doc_10',
    labelTamil: '10. ஆவணம்',
    labelEnglish: '10. Document',
    fieldType: 'text',
    placeholder: 'வாக்குமூலம் & மறுவாக்குமூலம்',
    defaultValue: 'திரு. பன்னீர்செல்வம் என்பவரது வாக்கு மூலம் & மறுவாக்குமூலம்',
    defaultEnglish: 'Statement & Further Statement of Mr. Panneer Selvam',
    profileHint: '',
  },
  {
    key: 'doc_11',
    labelTamil: '11. ஆவணம்',
    labelEnglish: '11. Document',
    fieldType: 'text',
    placeholder: 'வாக்குமூலம்',
    defaultValue: 'திருமதி. மீனாட்சி என்பவரது வாக்கு மூலம்.',
    defaultEnglish: 'Statement of Mrs. Meenakshi.',
    profileHint: '',
  },
  {
    key: 'doc_12',
    labelTamil: '12. ஆவணம்',
    labelEnglish: '12. Document',
    fieldType: 'text',
    placeholder: 'வாக்குமூலம்',
    defaultValue: 'திருமதி. சகாயம் என்பவரது வாக்கு மூலம்.',
    defaultEnglish: 'Statement of Mrs. Sagayam.',
    profileHint: '',
  },
  {
    key: 'doc_13',
    labelTamil: '13. ஆவணம்',
    labelEnglish: '13. Document',
    fieldType: 'text',
    placeholder: 'வாக்குமூலம்',
    defaultValue: 'திருமதி. மணிமேகலை என்பவரது வாக்குமூலம்',
    defaultEnglish: 'Statement of Mrs. Manimegalai',
    profileHint: '',
  },
  {
    key: 'doc_14',
    labelTamil: '14. ஆவணம்',
    labelEnglish: '14. Document',
    fieldType: 'text',
    placeholder: 'வாக்குமூலம்',
    defaultValue: 'திருமதி. கல்பனா என்பவரது வாக்கு மூலம்.',
    defaultEnglish: 'Statement of Mrs. Kalpana.',
    profileHint: '',
  },
  {
    key: 'doc_15',
    labelTamil: '15. ஆவணம்',
    labelEnglish: '15. Document',
    fieldType: 'text',
    placeholder: 'வாக்குமூலம்',
    defaultValue: 'திருமதி. வரலட்சுமி என்பவரது வாக்கு மூலம்.',
    defaultEnglish: 'Statement of Mrs. Varalakshmi.',
    profileHint: '',
  },
  {
    key: 'doc_16',
    labelTamil: '16. ஆவணம்',
    labelEnglish: '16. Document',
    fieldType: 'text',
    placeholder: 'மருத்துவர் வாக்குமூலம்',
    defaultValue: 'Dr. திரு. அஜய்மித்ரா என்பவரது வாக்கு மூலம்',
    defaultEnglish: 'Statement of Dr. Mr. Ajay Mithra',
    profileHint: '',
  },
  {
    key: 'doc_17',
    labelTamil: '17. ஆவணம்',
    labelEnglish: '17. Document',
    fieldType: 'text',
    placeholder: 'மருத்துவர் வாக்குமூலம்',
    defaultValue: 'DR. திரு. சுபாரஞ்சன் நரேந்திரா என்பவரது வாக்குமூலம்',
    defaultEnglish: 'Statement of Dr. Mr. Subharanjan Narendra',
    profileHint: '',
  },
  {
    key: 'doc_18',
    labelTamil: '18. ஆவணம்',
    labelEnglish: '18. Document',
    fieldType: 'text',
    placeholder: 'கைது அட்டை',
    defaultValue: 'கைது அட்டை',
    defaultEnglish: 'Arrest Card',
    profileHint: '',
  },
  {
    key: 'doc_19',
    labelTamil: '19. ஆவணம்',
    labelEnglish: '19. Document',
    fieldType: 'text',
    placeholder: 'கைது குறிப்பாணை',
    defaultValue: 'கைது குறிப்பாணை',
    defaultEnglish: 'Arrest Memo',
    profileHint: '',
  },
  {
    key: 'doc_20',
    labelTamil: '20. ஆவணம்',
    labelEnglish: '20. Document',
    fieldType: 'text',
    placeholder: 'ஒப்புதல் வாக்குமூலம்',
    defaultValue: 'எதிரி -2 வடிவேல் என்பவரது ஒப்புதல் வாக்கு மூலம்',
    defaultEnglish: 'Confession Statement of Accused-2 Vadivel',
    profileHint: '',
  },
  {
    key: 'doc_21',
    labelTamil: '21. ஆவணம்',
    labelEnglish: '21. Document',
    fieldType: 'text',
    placeholder: 'அடைப்புக் காவல் அறிக்கை',
    defaultValue: 'அடைப்புக் காவல் அறிக்கை',
    defaultEnglish: 'Remand Report',
    profileHint: '',
  },
  {
    key: 'doc_22',
    labelTamil: '22. ஆவணம்',
    labelEnglish: '22. Document',
    fieldType: 'text',
    placeholder: 'விபத்து பதிவேடு',
    defaultValue: 'விபத்து பதிவேடு',
    defaultEnglish: 'Accident Register',
    profileHint: '',
  },
  {
    key: 'doc_23',
    labelTamil: '23. ஆவணம்',
    labelEnglish: '23. Document',
    fieldType: 'text',
    placeholder: 'காயச் சான்றிதழ்',
    defaultValue: 'காயச் சான்றிதழ்',
    defaultEnglish: 'Wound Certificate',
    profileHint: '',
  },
  {
    key: 'doc_24',
    labelTamil: '24. ஆவணம்',
    labelEnglish: '24. Document',
    fieldType: 'textarea',
    placeholder: 'முன் ஜாமின் உத்தரவு விவரம்',
    defaultValue:
      'Crl .MP No 13623/2024 ன் படி கனம் 23 வது கூடுதல் அமர்வு நீதிமன்ற நீதிபதி அவர்களால் கடந்த 08.05.2024 ம் தேதி முன் ஜாமின்',
    defaultEnglish:
      "Anticipatory Bail Order passed by the Hon'ble XXIII Additional Sessions Judge in Crl.M.P. No. 13623/2024 dated 08.05.2024",
    profileHint: '',
  },
];

const LIST_OF_DOCUMENTS_BLOCKS: StructuredDocBlock[] = [
  {
    blockType: 'title',
    align: 'center',
    bold: true,
    underline: true,
    tamilText: 'ஆவணங்கள் பட்டியல்',
    englishText: 'LIST OF DOCUMENTS',
  },
  {
    blockType: 'heading',
    align: 'center',
    bold: false,
    underline: true,
    tamilText: '{{station_crime_header}}',
    englishText: '{{station_crime_header}}',
  },
  {
    blockType: 'heading',
    align: 'center',
    bold: false,
    underline: true,
    tamilText: 'சட்டப்பிரிவுகள் {{sections_line}}',
    englishText: 'Sections of Law {{sections_line}}',
  },
  {
    blockType: 'table',
    align: 'left',
    tamilText: '',
    englishText: '',
    tableDisableZebra: true,
    tableColWidthsPct: [9, 75, 16],
    tableColAligns: ['center', 'left', 'center'],
    tableHeadersTamil: ['வ.எண்', 'ஆவணங்களின் விவரங்கள்', 'பக்கங்கள்'],
    tableHeadersEnglish: ['S.No', 'Description of Documents', 'Pages'],
    tableRowsTamil: Array.from({ length: 24 }, (_, i) => [`${i + 1}.`, `{{doc_${i + 1}}}`, '']),
    tableRowsEnglish: Array.from({ length: 24 }, (_, i) => [`${i + 1}.`, `{{doc_${i + 1}}}`, '']),
  },
];

const SEIZURE_MAHAZAR_FIELDS: ApplicationField[] = [
  {
    key: 'sm_1_station',
    labelTamil: '1. காவல்நிலையம், குற்ற எண் & சட்டப்பிரிவுகள்',
    labelEnglish: '1. Police Station, Crime No. & Sections',
    fieldType: 'textarea',
    placeholder: 'H1 வண்ணாரப்பேட்டை காவல் நிலையம், குற்ற எண்: ..., ச.பி. ...',
    defaultValue: 'H1 வண்ணாரப்பேட்டை காவல் நிலையம்',
    defaultEnglish: 'H1 Washermenpet Police Station',
    profileHint: 'station',
  },
  {
    key: 'sm_2_date_time_place',
    labelTamil: '2. சொத்து கைப்பற்றப்பட்ட தேதி, மணி மற்றும் இடம்',
    labelEnglish: '2. Date, Time and Place of Seizure of Property',
    fieldType: 'text',
    placeholder: '07.12.2024 ம் தேதி',
    defaultValue: '07.12.2024 ம் தேதி',
    defaultEnglish: 'On 07.12.2024',
    profileHint: '',
  },
  {
    key: 'sm_3_seized_by',
    labelTamil: '3. சொத்து யாரால் கைப்பற்றப்பட்டது',
    labelEnglish: '3. By Whom Property was Seized',
    fieldType: 'textarea',
    placeholder: 'அதிகாரி பெயர், பதவி, காவல் நிலையம்',
    defaultValue: 'கார்த்திகேயன். A, உதவி ஆய்வாளர், ச/ஒ, H1 வண்ணாரப்பேட்டை கா.நி, சென்னை - 21',
    defaultEnglish: 'Karthikeyan A., Sub Inspector of Police (L&O), H1 Washermenpet P.S., Chennai - 21',
    profileHint: 'officerName',
  },
  {
    key: 'sm_4_seized_from',
    labelTamil: '4. சொத்து யாரிடமிருந்து கைப்பற்றப்பட்டது',
    labelEnglish: '4. From Whom Property was Seized',
    fieldType: 'textarea',
    placeholder: 'நபர் பெயர், வயது, தந்தை பெயர், முகவரி',
    defaultValue:
      'முகமது ரியாஸ் அ/வ 25, S/o முகமது அன்சா, No.12 போர்ச்சுகீஸ் சர்ச் சந்து, ஏழுகிணறு, சென்னை - 01',
    defaultEnglish:
      'Mohamed Riyaz M/a 25, S/o Mohamed Ansa, No. 12 Portuguese Church Lane, Seven Wells, Chennai - 01',
    profileHint: 'accusedName',
  },
  {
    key: 'sm_5_presence',
    labelTamil: '5. சொத்து யார் முன்னிலையில் கைப்பற்றப்பட்டது',
    labelEnglish: '5. In Whose Presence Property was Seized',
    fieldType: 'textarea',
    placeholder: 'சாட்சிகள் பெயர், பதவி, காவல் நிலையம்',
    defaultValue:
      '1) திரு. ஜெயச்சந்திரன் HC 27612, H1 வண்ணாரப்பேட்டை கா.நி, சென்னை-21.\n2) திரு. வினோத்குமார் HC 31479, H1 வண்ணாரப்பேட்டை கா.நி, சென்னை-21.',
    defaultEnglish:
      '1) Mr. Jayachandran, HC 27612, H1 Washermenpet P.S., Chennai - 21.\n2) Mr. Vinothkumar, HC 31479, H1 Washermenpet P.S., Chennai - 21.',
    profileHint: '',
  },
  {
    key: 'sm_6_property',
    labelTamil: '6. கைப்பற்றப்பட்ட சொத்தின் விவரம்',
    labelEnglish: '6. Description of Property Seized',
    fieldType: 'textarea',
    placeholder: 'கைப்பற்றப்பட்ட சொத்து விவரம் (விருப்பமிருப்பின் உள்ளிடவும்)',
    defaultValue: '',
    defaultEnglish: '',
    profileHint: '',
  },
  {
    key: 'sm_7_accused_sign',
    labelTamil: '7. எதிரியின் கையொப்பம்',
    labelEnglish: '7. Signature of the Accused',
    fieldType: 'text',
    placeholder: 'எதிரியின் கையொப்பம் / பெயர் (காலியாக விடலாம்)',
    defaultValue: '',
    defaultEnglish: '',
    profileHint: '',
  },
  {
    key: 'sm_8_witness_sign',
    labelTamil: '8. சாட்சிகளின் கையொப்பம்',
    labelEnglish: '8. Signature of the Witnesses',
    fieldType: 'textarea',
    placeholder: 'சாட்சிகளின் கையொப்பம் / பெயர் (காலியாக விடலாம்)',
    defaultValue: '',
    defaultEnglish: '',
    profileHint: '',
  },
  {
    key: 'sm_inspector_sign',
    labelTamil: 'காவல் ஆய்வாளர் கையொப்பப் பகுதி',
    labelEnglish: 'Inspector of Police Signature Block',
    fieldType: 'textarea',
    placeholder: 'காவல் ஆய்வாளர்\nH1- வண்ணாரப்பேட்டை கா.நி\nசென்னை-21',
    defaultValue: 'காவல் ஆய்வாளர்\nH1- வண்ணாரப்பேட்டை கா.நி\nசென்னை-21',
    defaultEnglish: 'Inspector of Police\nH1- Washermenpet P.S.\nChennai-21',
    profileHint: '',
  },
];

const SEIZURE_MAHAZAR_BLOCKS: StructuredDocBlock[] = [
  {
    blockType: 'title',
    align: 'center',
    bold: true,
    underline: true,
    tamilText: 'கைப்பற்றுதல் மகஜர்',
    englishText: 'SEIZURE MAHAZAR',
  },
  {
    blockType: 'table',
    align: 'left',
    tamilText: '',
    englishText: '',
    tableDisableZebra: true,
    tableColWidthsPct: [7, 35, 58],
    tableColAligns: ['center', 'left', 'left'],
    tableHeadersTamil: [],
    tableHeadersEnglish: [],
    tableRowsTamil: [
      ['1', 'காவல்நிலையம் குற்ற எண் சட்டப்பிரிவுகள்', '{{sm_1_station}}'],
      ['2', 'சொத்து கைப்பற்றப்பட்ட தேதி மணி மற்றும் இடம்', '{{sm_2_date_time_place}}'],
      ['3', 'சொத்து யாரால் கைப்பற்றப்பட்டது', '{{sm_3_seized_by}}'],
      ['4', 'சொத்து யாரிடமிருந்து கைப்பற்றப்பட்டது', '{{sm_4_seized_from}}'],
      ['5', 'சொத்து யார் முன்னிலையில் கைப்பற்றப்பட்டது', '{{sm_5_presence}}'],
      ['6', 'கைப்பற்றப்பட்ட சொத்தின் விவரம்', '{{?sm_6_property}}'],
      ['7', 'எதிரியின் கையொப்பம்', '{{?sm_7_accused_sign}}'],
      ['8', 'சாட்சிகளின் கையொப்பம்', '{{?sm_8_witness_sign}}'],
    ],
    tableRowsEnglish: [
      ['1', 'Police Station, Crime No. & Sections', '{{sm_1_station}}'],
      ['2', 'Date, Time and Place of Seizure of Property', '{{sm_2_date_time_place}}'],
      ['3', 'By Whom Property was Seized', '{{sm_3_seized_by}}'],
      ['4', 'From Whom Property was Seized', '{{sm_4_seized_from}}'],
      ['5', 'In Whose Presence Property was Seized', '{{sm_5_presence}}'],
      ['6', 'Description of Property Seized', '{{?sm_6_property}}'],
      ['7', 'Signature of the Accused', '{{?sm_7_accused_sign}}'],
      ['8', 'Signature of the Witnesses', '{{?sm_8_witness_sign}}'],
    ],
  },
  {
    blockType: 'paragraph',
    align: 'left',
    tamilText: '',
    englishText: '',
    rightTamilText: '\n\n\n{{sm_inspector_sign}}',
    rightEnglishText: '\n\n\n{{sm_inspector_sign}}',
    rightAlign: 'center',
  },
];

const HAIR_BEARD_PERMISSION_FIELDS: ApplicationField[] = [
  {
    key: 'hb_sender_name_no',
    labelTamil: '1. அனுப்புநர் பெயர் & எண்',
    labelEnglish: '1. Sender Name & No.',
    fieldType: 'text',
    placeholder: 'த. ரவிசந்திரன் (மு.கா.எண் 55555)',
    defaultValue: 'த. ரவிசந்திரன் (மு.கா.எண் 55555)',
    defaultEnglish: 'T. Ravichandran (HC No. 55555)',
    profileHint: 'officerName',
  },
  {
    key: 'hb_sender_station_address',
    labelTamil: '2. அனுப்புநர் காவல் நிலைய முகவரி',
    labelEnglish: '2. Sender Police Station Address',
    fieldType: 'textarea',
    placeholder: 'எச்.1 வண்ணாரப்பேட்டை கா.நி,\nவண்ணாரப்பேட்டை,\nசென்னை 21.',
    defaultValue: 'எச்.1 வண்ணாரப்பேட்டை கா.நி,\nவண்ணாரப்பேட்டை,\nசென்னை 21.',
    defaultEnglish: 'H-1 Washermenpet P.S.,\nWashermenpet,\nChennai - 21.',
    profileHint: 'station',
  },
  {
    key: 'hb_recipient_address',
    labelTamil: '3. பெறுநர் முகவரி',
    labelEnglish: '3. Recipient Address',
    fieldType: 'textarea',
    placeholder: 'கனம் காவல் உதவி ஆணையாளர் அவர்கள்,\nவண்ணாரப்பேட்டை சரகம்,\nதண்டையார் பேட்டை,\nசென்னை 81.',
    defaultValue:
      'கனம் காவல் உதவி ஆணையாளர் அவர்கள்,\nவண்ணாரப்பேட்டை சரகம்,\nதண்டையார் பேட்டை,\nசென்னை 81.',
    defaultEnglish:
      'The Assistant Commissioner of Police,\nWashermenpet Range,\nTondiarpet,\nChennai - 81.',
    profileHint: '',
  },
  {
    key: 'hb_station_name',
    labelTamil: '4. பணிபுரியும் காவல் நிலையம்',
    labelEnglish: '4. Police Station Name',
    fieldType: 'text',
    placeholder: 'எச்.1 வண்ணாரப்பேட்டை காவல் நிலையத்தில்',
    defaultValue: 'எச்.1 வண்ணாரப்பேட்டை காவல் நிலையத்தில்',
    defaultEnglish: 'H-1 Washermenpet Police Station',
    profileHint: '',
  },
  {
    key: 'hb_rank',
    labelTamil: '5. பதவி',
    labelEnglish: '5. Rank / Designation',
    fieldType: 'text',
    placeholder: 'தலைமை காவலராக',
    defaultValue: 'தலைமை காவலராக',
    defaultEnglish: 'Head Constable',
    profileHint: 'officerRank',
  },
  {
    key: 'hb_reason',
    labelTamil: '6. அனுமதி காரணம் (நேர்த்திகடன் / விரதம்)',
    labelEnglish: '6. Reason for Permission (Vow / Fasting)',
    fieldType: 'textarea',
    placeholder: 'திருசெந்தூர் அருள்மிகு முருகன் கோயிலுக்கு விரதம் இருந்து பாதயாத்திரை நேர்த்திகடன் செலுத்த வேண்டியிருப்பதால்',
    defaultValue:
      'திருசெந்தூர் அருள்மிகு முருகன் கோயிலுக்கு விரதம் இருந்து பாதயாத்திரை நேர்த்திகடன் செலுத்த வேண்டியிருப்பதால்',
    defaultEnglish:
      'I need to observe fasting and undertake a padayatra (foot pilgrimage) vow to Arulmigu Murugan Temple, Tiruchendur',
    profileHint: '',
  },
  {
    key: 'hb_from_date',
    labelTamil: '7. தொடங்கும் தேதி',
    labelEnglish: '7. From Date',
    fieldType: 'date',
    placeholder: '02.01.2027',
    defaultValue: '02.01.2027',
    defaultEnglish: '02.01.2027',
    profileHint: '',
  },
  {
    key: 'hb_to_date',
    labelTamil: '8. முடியும் தேதி',
    labelEnglish: '8. To Date',
    fieldType: 'date',
    placeholder: '25.01.2027',
    defaultValue: '25.01.2027',
    defaultEnglish: '25.01.2027',
    profileHint: '',
  },
  {
    key: 'hb_total_days',
    labelTamil: '9. மொத்த நாட்கள்',
    labelEnglish: '9. Total Days',
    fieldType: 'text',
    placeholder: '24',
    defaultValue: '24',
    defaultEnglish: '24',
    profileHint: '',
  },
  {
    key: 'hb_letter_date',
    labelTamil: '10. விண்ணப்ப தேதி',
    labelEnglish: '10. Letter Date',
    fieldType: 'date',
    placeholder: '30.12.2026',
    defaultValue: '30.12.2026',
    defaultEnglish: '30.12.2026',
    profileHint: 'date',
  },
];

const HAIR_BEARD_PERMISSION_BLOCKS: StructuredDocBlock[] = [
  {
    blockType: 'paragraph',
    align: 'left',
    tamilText: 'அனுப்புநர்',
    englishText: 'From',
  },
  {
    blockType: 'paragraph',
    align: 'left',
    indentLevel: 1,
    tamilText: '{{hb_sender_name_no}}\n{{hb_sender_station_address}}',
    englishText: '{{hb_sender_name_no}}\n{{hb_sender_station_address}}',
  },
  {
    blockType: 'paragraph',
    align: 'left',
    tamilText: 'பெறுநர்',
    englishText: 'To',
  },
  {
    blockType: 'paragraph',
    align: 'left',
    indentLevel: 1,
    firstLineBold: true,
    tamilText: '{{hb_recipient_address}}',
    englishText: '{{hb_recipient_address}}',
  },
  {
    blockType: 'paragraph',
    align: 'center',
    tamilText:
      'பொருள்-தலைமுடி மற்றும் முகச்சவரம் செய்யாமல் இருக்க\nஅனுமதி வேண்டுதல் தொடர்பாக.\n**********',
    englishText:
      'Sub: Request for permission to grow hair and beard without shaving - Reg.\n**********',
  },
  {
    blockType: 'paragraph',
    align: 'left',
    tamilText: 'அய்யா,',
    englishText: 'Sir,',
  },
  {
    blockType: 'paragraph',
    align: 'left',
    firstLineIndent: true,
    justify: true,
    tamilText:
      'நான் {{hb_station_name}} {{hb_rank}} பணிபுரிந்து வருகிறேன். நான் {{hb_reason}} {{hb_from_date}} முதல் {{hb_to_date}} வரை {{hb_total_days}} நாட்கள் தலை முடி மற்றும் முகச்சவரம் செய்யாமல் இருக்க அனுமதி வழங்குமாறு கனம் அய்யா அவர்களை பணிவுடன் கேட்டுக்கொள்கிறேன்.',
    englishText:
      'I am working as {{hb_rank}} at {{hb_station_name}}. Since {{hb_reason}}, I humbly request you to kindly grant me permission not to cut my hair and shave my beard for {{hb_total_days}} days from {{hb_from_date}} to {{hb_to_date}}.',
  },
  {
    blockType: 'paragraph',
    align: 'left',
    tamilText: '\nநாள்- {{hb_letter_date}}',
    englishText: '\nDate- {{hb_letter_date}}',
    rightTamilText: 'இப்படிக்கு,\nதங்கள் உண்மையுள்ள காவலர்\n\n\n\n{{hb_sender_name_no}}',
    rightEnglishText: 'Yours faithfully,\n\n\n\n{{hb_sender_name_no}}',
    rightAlign: 'center',
  },
];

export const BUILTIN_APPLICATION_TEMPLATES: ApplicationTemplate[] = [
  {
    id: 'el_leave_request_model',
    categoryLabel: 'ஈட்டிய விடுப்பு வேண்டுதல்',
    formTitleTamil: 'ஈட்டிய விடுப்பு வேண்டுதல்',
    formTitleEnglish: 'EARNED LEAVE REQUEST APPLICATION',
    sourceType: 'pdf',
    fields: EL_LEAVE_SIVA_FIELDS,
    templateBlocks: EL_LEAVE_SIVA_BLOCKS,
  },
  {
    id: 'hair_beard_permission_request',
    categoryLabel: 'தலைமுடி & முகச்சவரம் அனுமதி',
    formTitleTamil: 'தலைமுடி மற்றும் முகச்சவரம் செய்யாமல் இருக்க அனுமதி வேண்டுதல்',
    formTitleEnglish: 'PERMISSION REQUEST TO GROW HAIR AND BEARD',
    sourceType: 'image',
    fields: HAIR_BEARD_PERMISSION_FIELDS,
    templateBlocks: HAIR_BEARD_PERMISSION_BLOCKS,
  },
  {
    id: 'arrest_card_58',
    categoryLabel: 'கைது அட்டை (58 CrPC)',
    formTitleTamil: 'குற்றவியல் நடைமுறைச் சட்டம் பிரிவு 58-ன் கீழ் கைது அட்டை',
    formTitleEnglish: 'Arrest Card Under Section 58 CrPC',
    sourceType: 'image',
    fields: ARREST_CARD_58_FIELDS,
    templateBlocks: ARREST_CARD_58_BLOCKS,
  },
  {
    id: 'arrest_memo',
    categoryLabel: 'கைது குறிப்பாணை',
    formTitleTamil: 'கைது குறிப்பாணை',
    formTitleEnglish: 'ARREST MEMO',
    sourceType: 'image',
    fields: ARREST_MEMO_FIELDS,
    templateBlocks: ARREST_MEMO_BLOCKS,
  },
  {
    id: 'list_of_documents',
    categoryLabel: 'ஆவணங்கள் பட்டியல்',
    formTitleTamil: 'ஆவணங்கள் பட்டியல்',
    formTitleEnglish: 'LIST OF DOCUMENTS',
    sourceType: 'image',
    fields: LIST_OF_DOCUMENTS_FIELDS,
    templateBlocks: LIST_OF_DOCUMENTS_BLOCKS,
  },
  {
    id: 'seizure_mahazar',
    categoryLabel: 'கைப்பற்றுதல் மகஜர்',
    formTitleTamil: 'கைப்பற்றுதல் மகஜர்',
    formTitleEnglish: 'SEIZURE MAHAZAR',
    sourceType: 'image',
    fields: SEIZURE_MAHAZAR_FIELDS,
    templateBlocks: SEIZURE_MAHAZAR_BLOCKS,
  },
  ...EL_SURRENDER_PDF_TEMPLATES,
  POLICE_PASSPORT_TEMPLATE,
  ...DEATH_AND_POSTMORTEM_TEMPLATES,
  ...WASHERMENPET_PDF_TEMPLATES_PART1,
  ...WASHERMENPET_PDF_TEMPLATES_PART2,
];

function interpolate(text: string, values: Record<string, string>): string {
  return String(text || '')
    .replace(
      /\[\[([^\[\]]*?)\{\{([a-zA-Z0-9_]+)\}\}([^\[\]]*?)\]\]/g,
      (_full, before: string, key: string, after: string) => {
        const val = (values[key] || '').trim();
        return val ? `${before}${val}${after}` : '';
      }
    )
    .replace(/\{\{\?([a-zA-Z0-9_]+)\}\}/g, (_full, key: string) => {
      return (values[key] || '').trim();
    })
    .replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_full, key: string) => {
      const val = (values[key] || '').trim();
      return val || '________';
    });
}

export function renderFilledApplication(
  template: ApplicationTemplate,
  tamilValues: Record<string, string>,
  englishValues: Record<string, string>
): {
  filledBlocks: StructuredDocBlock[];
  fullTamilText: string;
  fullEnglishText: string;
  rowPayload: FontRowPayload;
} {
  const filledBlocks: StructuredDocBlock[] = template.templateBlocks.map((b) => ({
    ...b,
    tamilText: interpolate(b.tamilText, tamilValues),
    englishText: interpolate(b.englishText, englishValues),
    rightTamilText: b.rightTamilText ? interpolate(b.rightTamilText, tamilValues) : undefined,
    rightEnglishText: b.rightEnglishText ? interpolate(b.rightEnglishText, englishValues) : undefined,
    keyTamil: b.keyTamil ? interpolate(b.keyTamil, tamilValues) : undefined,
    valueTamil: b.valueTamil ? interpolate(b.valueTamil, tamilValues) : undefined,
    keyEnglish: b.keyEnglish ? interpolate(b.keyEnglish, englishValues) : undefined,
    valueEnglish: b.valueEnglish ? interpolate(b.valueEnglish, englishValues) : undefined,
    tableHeadersTamil: b.tableHeadersTamil?.map((h) => interpolate(h, tamilValues)),
    tableRowsTamil: b.tableRowsTamil?.map((r) => r.map((c) => interpolate(c, tamilValues))),
    tableHeadersEnglish: b.tableHeadersEnglish?.map((h) => interpolate(h, englishValues)),
    tableRowsEnglish: b.tableRowsEnglish?.map((r) => r.map((c) => interpolate(c, englishValues))),
  }));

  const blockToLines = (blocks: StructuredDocBlock[], lang: 'ta' | 'en'): string[] =>
    blocks
      .map((b) => {
        if (b.blockType === 'key_value') {
          const k = lang === 'en' ? b.keyEnglish : b.keyTamil;
          const v = lang === 'en' ? b.valueEnglish : b.valueTamil;
          if (k && v) return `${k}: ${v}`;
        }
        if (b.blockType === 'table') {
          const headers = lang === 'en' ? b.tableHeadersEnglish : b.tableHeadersTamil;
          const rows = lang === 'en' ? b.tableRowsEnglish : b.tableRowsTamil;
          const lines: string[] = [];
          if (headers?.length) lines.push(headers.join(' | '));
          if (rows?.length) rows.forEach((r) => lines.push(r.join(' | ')));
          return lines.join('\n');
        }
        const main = (lang === 'en' ? b.englishText : b.tamilText).trimEnd();
        const right = (lang === 'en' ? b.rightEnglishText : b.rightTamilText)?.trimEnd();
        if (right) return `${main}\n\n${right}`.trim();
        return main.trim();
      })
      .filter(Boolean);

  const fullTamilText = blockToLines(filledBlocks, 'ta').join('\n\n');
  const fullEnglishText = blockToLines(filledBlocks, 'en').join('\n\n');

  return {
    filledBlocks,
    fullTamilText,
    fullEnglishText,
    rowPayload: buildRowPayload(fullTamilText, fullEnglishText),
  };
}

export interface ManualFormFieldDraft {
  labelTamil: string;
  labelEnglish?: string;
  fieldType: FormFieldType;
  placeholder?: string;
  profileHint?: FormProfileHint;
}

export interface ManualFormTemplateInput {
  formTitleTamil: string;
  formTitleEnglish?: string;
  subtitleTamil?: string;
  subtitleEnglish?: string;
  layoutMode: 'table' | 'key_value';
  includeSignature?: boolean;
  fields: ManualFormFieldDraft[];
}

export function createManualApplicationTemplate(
  input: ManualFormTemplateInput
): ApplicationTemplate {
  const titleTa = input.formTitleTamil.trim() || 'புதிய விண்ணப்பப் படிவம்';
  const titleEn = (input.formTitleEnglish || '').trim() || titleTa;
  const subTa = (input.subtitleTamil || '').trim();
  const subEn = (input.subtitleEnglish || '').trim() || subTa;

  const cleanFields: ApplicationField[] = input.fields
    .filter((f) => f.labelTamil.trim() || (f.labelEnglish || '').trim())
    .map((f, idx) => {
      const labelTa = f.labelTamil.trim() || (f.labelEnglish || '').trim();
      const labelEn = (f.labelEnglish || '').trim() || labelTa;
      const safeKey = `custom_f_${idx + 1}`;
      return {
        key: safeKey,
        labelTamil: `${idx + 1}. ${labelTa}`,
        labelEnglish: `${idx + 1}. ${labelEn}`,
        fieldType: f.fieldType || 'text',
        placeholder: (f.placeholder || '').trim() || labelTa,
        defaultValue: '',
        profileHint: f.profileHint || '',
      };
    });

  const templateBlocks: StructuredDocBlock[] = [
    {
      blockType: 'title',
      align: 'center',
      tamilText: titleTa,
      englishText: titleEn,
    },
  ];

  if (subTa) {
    templateBlocks.push({
      blockType: 'paragraph',
      align: 'left',
      tamilText: subTa,
      englishText: subEn,
    });
  }

  if (input.layoutMode === 'table') {
    templateBlocks.push({
      blockType: 'table',
      align: 'left',
      tamilText: '',
      englishText: '',
      tableHeadersTamil: ['வ.எண்', 'விவரம்', 'தகவல்'],
      tableHeadersEnglish: ['S.No', 'Particulars', 'Details'],
      tableRowsTamil: cleanFields.map((f, idx) => [
        String(idx + 1),
        f.labelTamil.replace(/^\d+\.\s*/, ''),
        `{{${f.key}}}`,
      ]),
      tableRowsEnglish: cleanFields.map((f, idx) => [
        String(idx + 1),
        f.labelEnglish.replace(/^\d+\.\s*/, ''),
        `{{${f.key}}}`,
      ]),
    });
  } else {
    for (const f of cleanFields) {
      templateBlocks.push({
        blockType: 'key_value',
        align: 'left',
        keyTamil: f.labelTamil,
        valueTamil: `{{${f.key}}}`,
        keyEnglish: f.labelEnglish,
        valueEnglish: `{{${f.key}}}`,
        tamilText: `${f.labelTamil} : {{${f.key}}}`,
        englishText: `${f.labelEnglish} : {{${f.key}}}`,
      });
    }
  }

  if (input.includeSignature !== false) {
    templateBlocks.push({
      blockType: 'signature',
      align: 'right',
      tamilText: 'கையொப்பம் / அதிகாரி கையொப்பம்\nதேதி : ',
      englishText: 'Signature / Officer Signature\nDate : ',
    });
  }

  return {
    id: `manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    categoryLabel: titleTa.slice(0, 34),
    formTitleTamil: titleTa,
    formTitleEnglish: titleEn,
    isScanned: true,
    sourceType: 'manual',
    fields: cleanFields,
    templateBlocks,
  };
}

export function renderCombinedApplications(
  entries: Array<{
    template: ApplicationTemplate;
    tamilValues: Record<string, string>;
    englishValues: Record<string, string>;
  }>
): {
  filledBlocks: StructuredDocBlock[];
  fullTamilText: string;
  fullEnglishText: string;
  rowPayload: FontRowPayload;
} {
  if (entries.length === 1) {
    return renderFilledApplication(
      entries[0].template,
      entries[0].tamilValues,
      entries[0].englishValues
    );
  }

  const filledBlocks: StructuredDocBlock[] = [];
  const tamilSections: string[] = [];
  const englishSections: string[] = [];

  entries.forEach((entry, idx) => {
    if (idx > 0) {
      filledBlocks.push({
        blockType: 'paragraph',
        align: 'center',
        tamilText: '────────────────────────────────',
        englishText: '────────────────────────────────',
      });
    }
    const single = renderFilledApplication(
      entry.template,
      entry.tamilValues,
      entry.englishValues
    );
    filledBlocks.push(...single.filledBlocks);
    if (single.fullTamilText) tamilSections.push(single.fullTamilText);
    if (single.fullEnglishText) englishSections.push(single.fullEnglishText);
  });

  const fullTamilText = tamilSections.join('\n\n────────────────────────\n\n');
  const fullEnglishText = englishSections.join('\n\n────────────────────────\n\n');

  return {
    filledBlocks,
    fullTamilText,
    fullEnglishText,
    rowPayload: buildRowPayload(fullTamilText, fullEnglishText),
  };
}

export function applyTemplateEdit(
  existing: ApplicationTemplate,
  updates: {
    formTitleTamil: string;
    formTitleEnglish: string;
    fields: ApplicationField[];
  }
): ApplicationTemplate {
  const titleTa = updates.formTitleTamil.trim() || existing.formTitleTamil;
  const titleEn = updates.formTitleEnglish.trim() || titleTa;
  const nextFields = updates.fields
    .filter((f) => f.labelTamil.trim() || f.labelEnglish.trim())
    .map((f, idx) => ({
      ...f,
      key: f.key || `field_${idx + 1}`,
      labelTamil: f.labelTamil.trim() || f.labelEnglish.trim(),
      labelEnglish: f.labelEnglish.trim() || f.labelTamil.trim(),
      placeholder: f.placeholder.trim() || f.labelTamil.trim(),
    }));

  const fieldByKey = new Map(nextFields.map((f) => [f.key, f]));
  const referencedKeys = new Set<string>();
  let updatedTitle = false;
  let tableBlockIndex = -1;

  const updatedBlocks: StructuredDocBlock[] = [];
  existing.templateBlocks.forEach((b) => {
    if (b.blockType === 'title' && !updatedTitle) {
      updatedTitle = true;
      updatedBlocks.push({
        ...b,
        tamilText: titleTa,
        englishText: titleEn,
      });
      return;
    }

    if (b.blockType === 'key_value') {
      const m = `${b.valueTamil || ''} ${b.tamilText || ''}`.match(/\{\{([a-zA-Z0-9_]+)\}\}/);
      if (m) {
        const key = m[1];
        const field = fieldByKey.get(key);
        if (!field) {
          return; // field was removed
        }
        referencedKeys.add(key);
        updatedBlocks.push({
          ...b,
          keyTamil: field.labelTamil,
          keyEnglish: field.labelEnglish,
          valueTamil: `{{${key}}}`,
          valueEnglish: `{{${key}}}`,
          tamilText: `${field.labelTamil} : {{${key}}}`,
          englishText: `${field.labelEnglish} : {{${key}}}`,
        });
        return;
      }
    }

    if (b.blockType === 'table') {
      const rowsTa = b.tableRowsTamil || [];
      const rowsEn = b.tableRowsEnglish || [];
      const keptTa: string[][] = [];
      const keptEn: string[][] = [];
      let hadFieldRow = false;

      rowsTa.forEach((rowTa, rIdx) => {
        const rowEn = rowsEn[rIdx] || rowTa;
        const m = rowTa.join(' ').match(/\{\{([a-zA-Z0-9_]+)\}\}/);
        if (m) {
          hadFieldRow = true;
          const key = m[1];
          const field = fieldByKey.get(key);
          if (!field) return; // deleted
          referencedKeys.add(key);
          const cleanTa = field.labelTamil.replace(/^\d+\.\s*/, '');
          const cleanEn = field.labelEnglish.replace(/^\d+\.\s*/, '');
          if (rowTa.length >= 3) {
            keptTa.push([String(keptTa.length + 1), cleanTa, `{{${key}}}`]);
            keptEn.push([String(keptEn.length + 1), cleanEn, `{{${key}}}`]);
          } else if (rowTa.length === 2) {
            keptTa.push([cleanTa, `{{${key}}}`]);
            keptEn.push([cleanEn, `{{${key}}}`]);
          } else {
            keptTa.push(rowTa);
            keptEn.push(rowEn);
          }
        } else {
          keptTa.push(rowTa);
          keptEn.push(rowEn);
        }
      });

      if (hadFieldRow) {
        tableBlockIndex = updatedBlocks.length;
      }
      updatedBlocks.push({
        ...b,
        tableRowsTamil: keptTa,
        tableRowsEnglish: keptEn,
      });
      return;
    }

    // Track keys referenced inside paragraph/signature/split blocks
    for (const m of `${b.tamilText} ${b.englishText} ${b.rightTamilText || ''} ${b.rightEnglishText || ''}`.matchAll(
      /\{\{([a-zA-Z0-9_]+)\}\}/g
    )) {
      referencedKeys.add(m[1]);
    }
    updatedBlocks.push(b);
  });

  // Add any newly added fields that are not yet in templateBlocks
  const unreferenced = nextFields.filter((f) => !referencedKeys.has(f.key));
  if (unreferenced.length > 0) {
    if (tableBlockIndex !== -1) {
      const tbl = updatedBlocks[tableBlockIndex];
      const rowsTa = [...(tbl.tableRowsTamil || [])];
      const rowsEn = [...(tbl.tableRowsEnglish || [])];
      const colCount = rowsTa[0]?.length || 3;
      unreferenced.forEach((f) => {
        const cleanTa = f.labelTamil.replace(/^\d+\.\s*/, '');
        const cleanEn = f.labelEnglish.replace(/^\d+\.\s*/, '');
        if (colCount >= 3) {
          rowsTa.push([String(rowsTa.length + 1), cleanTa, `{{${f.key}}}`]);
          rowsEn.push([String(rowsEn.length + 1), cleanEn, `{{${f.key}}}`]);
        } else {
          rowsTa.push([cleanTa, `{{${f.key}}}`]);
          rowsEn.push([cleanEn, `{{${f.key}}}`]);
        }
      });
      updatedBlocks[tableBlockIndex] = {
        ...tbl,
        tableRowsTamil: rowsTa,
        tableRowsEnglish: rowsEn,
      };
    } else {
      const newKeyValues: StructuredDocBlock[] = unreferenced.map((f) => ({
        blockType: 'key_value',
        align: 'left',
        keyTamil: f.labelTamil,
        valueTamil: `{{${f.key}}}`,
        keyEnglish: f.labelEnglish,
        valueEnglish: `{{${f.key}}}`,
        tamilText: `${f.labelTamil} : {{${f.key}}}`,
        englishText: `${f.labelEnglish} : {{${f.key}}}`,
      }));
      const sigIdx = updatedBlocks.findIndex((b) => b.blockType === 'signature');
      if (sigIdx !== -1) {
        updatedBlocks.splice(sigIdx, 0, ...newKeyValues);
      } else {
        updatedBlocks.push(...newKeyValues);
      }
    }
  }

  return {
    ...existing,
    categoryLabel: titleTa.slice(0, 36),
    formTitleTamil: titleTa,
    formTitleEnglish: titleEn,
    fields: nextFields,
    templateBlocks: updatedBlocks,
  };
}

export function isMostlyTamil(text: string): boolean {
  const taMatches = text.match(/[\u0B80-\u0BFF]/g);
  return Boolean(taMatches && taMatches.length > 0);
}

export function buildEnglishValuesWithDefaults(
  fields: ApplicationField[],
  rawValues: Record<string, string>,
  resolvedEnglish?: Record<string, string>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    const resolved = resolvedEnglish?.[f.key];
    if (resolved !== undefined) {
      out[f.key] = resolved;
      continue;
    }
    const raw = (rawValues[f.key] ?? '').trim();
    if (!raw) {
      out[f.key] = '';
      continue;
    }
    if (f.defaultEnglish !== undefined && raw === (f.defaultValue || '').trim()) {
      out[f.key] = f.defaultEnglish;
    } else {
      out[f.key] = raw;
    }
  }
  return out;
}

export function hasUntranslatedTamilValue(
  fields: ApplicationField[],
  rawValues: Record<string, string>,
  resolvedEnglish?: Record<string, string>
): boolean {
  const merged = buildEnglishValuesWithDefaults(fields, rawValues, resolvedEnglish);
  return fields.some((f) => isMostlyTamil(merged[f.key] || ''));
}

async function translateFieldTamilToEnglish(val: string): Promise<string> {
  const firstPass = (await translateBiDirectional(val, 'ta', 'en')).trim();
  if (firstPass && !isMostlyTamil(firstPass)) {
    return firstPass;
  }

  // Multi-line fallback: translate each Tamil line separately so partial failures don't leave Tamil behind
  if (val.includes('\n')) {
    const lines = val.split('\n');
    const translatedLines = await Promise.all(
      lines.map(async (line) => {
        const trimmedLine = line.trim();
        if (!trimmedLine) return '';
        if (!isMostlyTamil(trimmedLine)) return trimmedLine;
        const lineEn = (await translateBiDirectional(trimmedLine, 'ta', 'en')).trim();
        return lineEn || trimmedLine;
      })
    );
    const joined = translatedLines.join('\n').trim();
    if (joined && (!isMostlyTamil(joined) || !firstPass)) {
      return joined;
    }
  }

  return firstPass || val;
}

export async function resolveBilingualValues(
  fields: ApplicationField[],
  rawValues: Record<string, string>
): Promise<{
  tamilValues: Record<string, string>;
  englishValues: Record<string, string>;
}> {
  const tamilValues: Record<string, string> = {};
  const englishValues: Record<string, string> = {};

  await Promise.all(
    fields.map(async (f) => {
      const val = (rawValues[f.key] || '').trim();
      if (!val) {
        tamilValues[f.key] = '';
        englishValues[f.key] = '';
        return;
      }

      if (/^[\d\s.+/@:-]+$/.test(val) || f.fieldType === 'phone' || f.fieldType === 'date') {
        tamilValues[f.key] = val;
        englishValues[f.key] = val;
        return;
      }

      if (f.defaultEnglish !== undefined && val === (f.defaultValue || '').trim()) {
        tamilValues[f.key] = val;
        englishValues[f.key] = f.defaultEnglish;
        return;
      }

      if (isMostlyTamil(val)) {
        tamilValues[f.key] = val;
        englishValues[f.key] = await translateFieldTamilToEnglish(val);
      } else {
        englishValues[f.key] = val;
        const ta = await translateBiDirectional(val, 'en', 'ta');
        tamilValues[f.key] = ta || val;
      }
    })
  );

  return { tamilValues, englishValues };
}

const FORM_ANALYZE_PATH = '/api/form-analyze';
const FORM_ANALYZE_RAW_PATH = '/api/form-analyze-raw';

async function prepareFormImage(file: File): Promise<{
  imageBase64: string;
  mimeType: string;
}> {
  const maxDim = 1800;
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(bitmap, 0, 0, w, h);
        bitmap.close();
        return { imageBase64: canvas.toDataURL('image/jpeg', 0.88), mimeType: 'image/jpeg' };
      }
      bitmap.close();
    } catch {
      // Fallback below
    }
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('படத்தைப் படிக்க முடியவில்லை.'));
        return;
      }
      resolve({ imageBase64: reader.result, mimeType: file.type || 'image/jpeg' });
    };
    reader.onerror = () => reject(new Error('படத்தைப் படிக்க முடியவில்லை.'));
    reader.readAsDataURL(file);
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('கோப்பைப் படிக்க முடியவில்லை.'));
        return;
      }
      resolve(reader.result);
    };
    reader.onerror = () => reject(new Error('கோப்பைப் படிக்க முடியவில்லை.'));
    reader.readAsDataURL(file);
  });
}

function detectSourceKind(file: File): {
  kind: 'image' | 'pdf' | 'word';
  mimeType: string;
} {
  const lower = file.name.toLowerCase();
  const mime = (file.type || '').toLowerCase();

  if (mime === 'application/pdf' || lower.endsWith('.pdf')) {
    return { kind: 'pdf', mimeType: 'application/pdf' };
  }
  if (
    lower.endsWith('.docx') ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return {
      kind: 'word',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
  }
  if (lower.endsWith('.doc') || mime === 'application/msword') {
    return { kind: 'word', mimeType: 'application/msword' };
  }
  if (lower.endsWith('.rtf') || mime === 'application/rtf' || mime === 'text/rtf') {
    return { kind: 'word', mimeType: 'application/rtf' };
  }
  if (lower.endsWith('.txt') || mime === 'text/plain') {
    return { kind: 'word', mimeType: 'text/plain' };
  }
  if (mime === 'application/zip' || mime === 'application/octet-stream') {
    return {
      kind: 'word',
      mimeType: mime,
    };
  }
  return { kind: 'image', mimeType: mime || 'image/jpeg' };
}

export async function analyzeApplicationFormFile(file: File): Promise<ApplicationTemplate> {
  const { kind, mimeType: detectedMime } = detectSourceKind(file);

  let fileBase64 = '';
  let mimeType = detectedMime;
  let useRawBinary = false;

  if (kind === 'image') {
    const prepared = await prepareFormImage(file);
    fileBase64 = prepared.imageBase64;
    mimeType = prepared.mimeType;
  } else {
    if (file.size > 24 * 1024 * 1024) {
      throw new Error('கோப்பு 24 MB-க்குக் குறைவாக இருக்க வேண்டும்.');
    }
    if (file.size > 10 * 1024 * 1024) {
      useRawBinary = true;
    } else {
      fileBase64 = await readFileAsDataUrl(file);
    }
  }

  let resp: Response | null = null;
  let data: {
    ok?: boolean;
    error?: string;
    formTitleTamil?: string;
    formTitleEnglish?: string;
    fields?: ApplicationField[];
    templateBlocks?: StructuredDocBlock[];
  } = {};

  for (let attempt = 1; attempt <= 2; attempt++) {
    if (useRawBinary) {
      const rawBuf = await file.arrayBuffer();
      resp = await fetchApiWithFallback(
        FORM_ANALYZE_RAW_PATH,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Mime-Type': mimeType,
            'X-File-Name': encodeURIComponent(file.name || 'form.pdf'),
          },
          body: rawBuf,
        },
        'படிவம் பகுப்பாய்வு செய்ய'
      );
    } else {
      resp = await fetchApiWithFallback(
        FORM_ANALYZE_PATH,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileBase64,
            mimeType,
            fileName: file.name,
          }),
        },
        'படிவம் பகுப்பாய்வு செய்ய'
      );
      if (resp.status === 413 && attempt === 1) {
        useRawBinary = true;
        continue;
      }
    }

    data = {};
    try {
      data = (await resp.json()) as typeof data;
    } catch {
      if (attempt === 1 && (resp.status === 502 || resp.status === 503 || resp.status === 504)) {
        await new Promise((resolve) => setTimeout(resolve, 1400));
        continue;
      }
      if (resp.status === 413) {
        throw new Error(
          'கோப்பு அளவு மிகப் பெரியது (413). தயவுசெய்து 24MB-க்குக் குறைவான கோப்பைப் பதிவேற்றவும்.'
        );
      }
      throw new Error(`படிவம் பகுப்பாய்வு சர்வர் பிழை (${resp.status}). சற்று நேரம் கழித்து மீண்டும் முயற்சிக்கவும்.`);
    }

    if (
      attempt === 1 &&
      (resp.status === 503 || resp.status === 502 || resp.status === 504)
    ) {
      await new Promise((resolve) => setTimeout(resolve, 1400));
      continue;
    }
    break;
  }

  if (!resp || !resp.ok || !data.ok || !Array.isArray(data.fields)) {
    throw new Error(data.error || 'படிவத்தை பகுப்பாய்வு செய்ய முடியவில்லை.');
  }

  const cleanFileBase = file.name.replace(/\.[^.]+$/, '').trim();
  const shortTitle =
    (data.formTitleTamil || cleanFileBase || 'புதிய படிவம்').trim().slice(0, 34);

  return {
    id: `custom_${Date.now()}`,
    categoryLabel: shortTitle,
    formTitleTamil: data.formTitleTamil || cleanFileBase || 'புதிய விண்ணப்பப் படிவம்',
    formTitleEnglish: data.formTitleEnglish || cleanFileBase || 'Custom Application Form',
    isScanned: true,
    sourceType: kind,
    fields: data.fields,
    templateBlocks: Array.isArray(data.templateBlocks) ? data.templateBlocks : [],
  };
}

export const analyzeApplicationFormPhoto = analyzeApplicationFormFile;
