// Starter charts of accounts for a project's budget. A template gives the sections
// (the top sheet's groups), the categories in each section and the accounts in each
// category, plus starting globals and markups. Everything can be changed afterwards.

export interface TemplateCategory { number: string; name: string; accounts: [string, string][] }
export interface TemplateSection { name: string; categories: TemplateCategory[] }
export interface BudgetTemplate {
  key: 'feature' | 'indie' | 'commercial' | 'blank';
  name: string;
  description: string;
  sections: TemplateSection[];
  globals: { name: string; value: number; source?: 'shoot_days' }[];
  /** percent of every section's total */
  markups: { name: string; percent: number }[];
}

const cat = (number: string, name: string, accounts: [string, string][] = []): TemplateCategory => ({ number, name, accounts });
/** Feature accounts are numbered within their category: 37-00 has 37-01, 37-02… */
const sub = (category: string, names: string[]): [string, string][] =>
  names.map((n, i) => [`${category.slice(0, 2)}-${String(i + 1).padStart(2, '0')}`, n]);

const feature: BudgetTemplate = {
  key: 'feature',
  name: 'Feature',
  description: 'The studio chart: Above the line, Production, Post production and Other, numbered 31-00 to 89-00.',
  sections: [
    {
      name: 'Above the line',
      categories: [
        cat('31-00', 'Story rights', sub('31', ['Rights purchase', 'Option payments'])),
        cat('32-00', 'Writer', sub('32', ['Screenwriter', 'Rewrites and polish'])),
        cat('33-00', 'Scenario miscellaneous', sub('33', ['Script copies and research'])),
        cat('36-00', 'Producer', sub('36', ['Executive producer', 'Producer', 'Co-producer', 'Producer\'s assistant'])),
        cat('37-00', 'Director', sub('37', ['Director', '2nd unit director', 'Assistant to the director'])),
        cat('38-00', 'Cast', sub('38', ['Principal cast', 'Supporting cast', 'Day players', 'Casting director', 'Rehearsals'])),
        cat('39-00', 'Bits and stunts', sub('39', ['Stunt coordinator', 'Stunt performers', 'Stunt equipment'])),
        cat('41-00', 'ATL travel and living', sub('41', ['Airfare', 'Hotel', 'Per diem'])),
      ],
    },
    {
      name: 'Production',
      categories: [
        cat('42-00', 'Extras and stand-ins', sub('42', ['Stand-ins', 'Extras', 'Extras casting'])),
        cat('43-00', 'Production staff', sub('43', ['Unit production manager', '1st assistant director', '2nd assistant director', 'Production coordinator', 'Script supervisor', 'Production assistants'])),
        cat('44-00', 'Wardrobe', sub('44', ['Costume designer', 'Costumers', 'Purchases', 'Rentals'])),
        cat('45-00', 'Make-up and hairdressing', sub('45', ['Key make-up', 'Key hair', 'Supplies'])),
        cat('47-00', 'Camera', sub('47', ['Director of photography', 'Camera operator', '1st assistant camera', '2nd assistant camera', 'DIT', 'Camera rental'])),
        cat('48-00', 'Media and dailies', sub('48', ['Media and drives', 'Dailies'])),
        cat('49-00', 'Set dressing', sub('49', ['Set decorator', 'Leadman', 'Swing gang', 'Purchases', 'Rentals'])),
        cat('50-00', 'Action props', sub('50', ['Property master', 'Purchases', 'Rentals'])),
        cat('51-00', 'Action props: vehicles', sub('51', ['Picture vehicles'])),
        cat('52-00', 'Character make-up and effects', sub('52', ['Special make-up effects'])),
        cat('53-00', 'Set designing', sub('53', ['Production designer', 'Art director', 'Graphics'])),
        cat('54-00', 'Set construction', sub('54', ['Construction coordinator', 'Labor', 'Materials'])),
        cat('55-00', 'Set strike', sub('55', ['Strike labor'])),
        cat('57-00', 'Production sound', sub('57', ['Production sound mixer', 'Boom operator', 'Sound rental'])),
        cat('58-00', 'Set lighting', sub('58', ['Gaffer', 'Best boy electric', 'Electricians', 'Lighting rental'])),
        cat('59-00', 'Set operation', sub('59', ['Key grip', 'Best boy grip', 'Grips', 'Grip rental'])),
        cat('60-00', 'Facilities', sub('60', ['Stages', 'Trailers and dressing rooms'])),
        cat('61-00', 'Special effects', sub('61', ['Special effects coordinator', 'Supplies'])),
        cat('62-00', 'Tests and rehearsals', sub('62', ['Camera tests', 'Rehearsals'])),
        cat('63-00', 'Locations', sub('63', ['Location manager', 'Site fees', 'Permits', 'Security', 'Catering', 'Craft service'])),
        cat('64-00', 'Transportation', sub('64', ['Transportation coordinator', 'Drivers', 'Vehicles', 'Fuel'])),
        cat('65-00', 'Second unit', sub('65', ['Second unit crew'])),
        cat('69-00', 'BTL travel and living', sub('69', ['Airfare', 'Hotel', 'Per diem'])),
      ],
    },
    {
      name: 'Post production',
      categories: [
        cat('70-00', 'Visual effects', sub('70', ['VFX vendor', 'VFX supervisor'])),
        cat('71-00', 'Projection', sub('71', ['Screening room'])),
        cat('72-00', 'Editing', sub('72', ['Editor', 'Assistant editor', 'Edit suite rental'])),
        cat('73-00', 'Titles', sub('73', ['Title design'])),
        cat('74-00', 'Music', sub('74', ['Composer', 'Music licensing'])),
        cat('76-00', 'Sound: pre and post', sub('76', ['Sound design', 'ADR', 'Foley', 'Mix'])),
        cat('78-00', 'Preview expenses', sub('78', ['Test screenings'])),
        cat('79-00', 'Lab and finishing', sub('79', ['Color grading', 'Deliverables'])),
        cat('80-00', 'Purchased footage', sub('80', ['Stock footage'])),
      ],
    },
    {
      name: 'Other',
      categories: [
        cat('85-00', 'Insurance and medical', sub('85', ['Production insurance', 'Medical exams'])),
        cat('87-00', 'Publicity', sub('87', ['Publicist', 'Stills photographer'])),
        cat('88-00', 'Miscellaneous', sub('88', ['Legal', 'Accounting fees', 'Bank charges'])),
        cat('89-00', 'Certificates and royalties', sub('89', ['Certificates', 'Royalties'])),
      ],
    },
  ],
  globals: [
    { name: 'Prep weeks', value: 4 }, { name: 'Shoot weeks', value: 4 },
    { name: 'Shoot days', value: 0, source: 'shoot_days' }, { name: 'Wrap weeks', value: 1 }, { name: 'Post weeks', value: 12 },
  ],
  markups: [{ name: 'Contingency', percent: 10 }],
};

const indie: BudgetTemplate = {
  key: 'indie',
  name: 'Indie (A to O)',
  description: 'Lettered sections A to M, then N production fee and O insurance, like a Google Sheet budget: good for shorts and small features.',
  sections: [
    {
      name: 'Production (A to H)',
      categories: [
        cat('A', 'Pre-pro and wrap labor', [['1', 'Head producer'], ['2', 'Line producer'], ['3', 'Unit production manager / locations'], ['4', 'Production accountant / bookkeeper'], ['5', 'LLC process, paperwork'], ['6', '1st AD (prep)'], ['7', 'Production assistant: pickup and return'], ['8', 'Art (prep)'], ['9', 'Casting director'], ['10', 'SAG fee on cast wages']]),
        cat('B', 'Shooting labor', [['20', '1st AD'], ['21', '2nd AD'], ['22', 'Production manager'], ['23', 'Director of photography'], ['24', '1st AC'], ['25', '2nd AC'], ['26', 'Gaffer'], ['27', 'Key grip'], ['28', 'Grip'], ['29', 'Production designer'], ['30', 'Set dresser / art director'], ['31', 'Stylist: wardrobe'], ['32', 'Key hair and make-up'], ['33', 'Sound mixer'], ['34', 'Key production assistant'], ['35', 'Driver / production assistant'], ['36', 'Intimacy coordinator']]),
        cat('C', 'Location, food and travel', [['100', 'Location fees'], ['101', 'Permits'], ['119', 'Production supplies'], ['120', 'Craft services'], ['121', 'Breakfast and lunch'], ['122', 'Crew ground transport'], ['123', 'Contingency: locations']]),
        cat('D', 'Make-up, wardrobe, cars, animals', [['140', 'Wardrobe purchase / rental'], ['141', 'Make-up supplies'], ['142', 'Picture vehicles'], ['143', 'Animals and wranglers']]),
        cat('E', 'Studio / stage rental', [['155', 'Shoot day rental'], ['156', 'Additional power: generator'], ['157', 'Misc studio charges']]),
        cat('F', 'Art department / rentals', [['172', 'Prop rental / purchase'], ['174', 'Art department trucking']]),
        cat('G', 'Equipment / trucks', [['200', 'Comms / walkies'], ['201', 'Camera rental'], ['202', 'Grip and electric rental'], ['203', 'G&E truck rental'], ['204', 'Rental van']]),
        cat('H', 'Miscellaneous', [['217', 'Petty cash'], ['219', 'Gas']]),
      ],
    },
    {
      name: 'Director, talent and post (I to M)',
      categories: [
        cat('I', 'Director / creative fees', [['227', 'Director: story'], ['229', 'Director: rate']]),
        cat('J', 'Talent', [['236', 'Principal cast'], ['242', 'Secondary roles'], ['245', 'Speaking roles'], ['261', 'Extras']]),
        cat('K', 'Post production labor', [['280', 'Editor'], ['282', 'Colorist']]),
        cat('L', 'Editorial, finishing', [['291', 'Digital graphics'], ['292', 'Voice over / ADR'], ['293', 'Sound design / mix'], ['294', 'Data storage / hard drives'], ['295', 'Distribution']]),
        cat('M', 'Music', [['298', 'Original music composition'], ['299', 'Original music recording'], ['300', 'Music library fees']]),
      ],
    },
  ],
  globals: [{ name: 'Prep days', value: 5 }, { name: 'Shoot days', value: 0, source: 'shoot_days' }, { name: 'Wrap days', value: 2 }],
  markups: [{ name: 'N: Production fee', percent: 0 }, { name: 'O: Insurance', percent: 0 }],
};

const commercial: BudgetTemplate = {
  key: 'commercial',
  name: 'Commercial (AICP)',
  description: 'The AICP bid form layout: sections A to X, with a production fee and insurance on top.',
  sections: [
    {
      name: 'Production (A to K)',
      categories: [
        cat('A', 'Prep crew', [['1', 'Line producer'], ['2', 'Production supervisor'], ['3', '1st assistant director'], ['4', 'Director of photography'], ['5', 'Production designer'], ['6', 'Location scout'], ['7', 'Production assistants']]),
        cat('B', 'Shoot crew', [['51', 'Line producer'], ['52', 'Production supervisor'], ['53', '1st assistant director'], ['54', '2nd assistant director'], ['55', 'Director of photography'], ['56', 'Camera operator'], ['57', '1st assistant camera'], ['58', '2nd assistant camera'], ['59', 'DIT'], ['60', 'Gaffer'], ['61', 'Best boy electric'], ['62', 'Electricians'], ['63', 'Key grip'], ['64', 'Best boy grip'], ['65', 'Grips'], ['66', 'Sound mixer'], ['67', 'Boom operator'], ['68', 'Stylist'], ['69', 'Hair and make-up'], ['70', 'Production assistants']]),
        cat('C', 'Prep and wrap expenses', [['101', 'Craft service'], ['102', 'Meals'], ['103', 'Transportation'], ['104', 'Office expenses']]),
        cat('D', 'Location expenses', [['121', 'Location fees'], ['122', 'Permits'], ['123', 'Location meals'], ['124', 'Police and security'], ['125', 'Location transportation']]),
        cat('E', 'Props, wardrobe and animals', [['141', 'Props'], ['142', 'Wardrobe'], ['143', 'Picture vehicles'], ['144', 'Animals and handlers']]),
        cat('F', 'Studio rental and expenses', [['161', 'Stage rental'], ['162', 'Power'], ['163', 'Studio expenses']]),
        cat('G', 'Art department labor', [['181', 'Art director'], ['182', 'Set decorator'], ['183', 'Prop master'], ['184', 'Art production assistants']]),
        cat('H', 'Art department expenses', [['201', 'Set dressing purchases'], ['202', 'Set dressing rentals'], ['203', 'Expendables']]),
        cat('I', 'Equipment rental', [['221', 'Camera rental'], ['222', 'Lighting rental'], ['223', 'Grip rental'], ['224', 'Sound rental'], ['225', 'Production trucks']]),
        cat('J', 'Media', [['241', 'Media and drives'], ['242', 'Data management']]),
        cat('K', 'Miscellaneous', [['261', 'Petty cash'], ['262', 'Shipping'], ['263', 'Accounting']]),
      ],
    },
    {
      name: 'Director, talent and other (L to P)',
      categories: [
        cat('L', 'Director / creative fees', [['281', 'Director: prep'], ['282', 'Director: shoot'], ['283', 'Director: post']]),
        cat('M', 'Talent', [['301', 'On-camera principals'], ['302', 'Extras'], ['303', 'Voice over']]),
        cat('N', 'Talent expenses', [['321', 'Agency fees'], ['322', 'Wardrobe allowance'], ['323', 'Talent travel']]),
        cat('O', 'Other', [['341', 'Other']]),
        cat('P', 'Custom', [['361', 'Custom']]),
      ],
    },
    {
      name: 'Post (Q to X)',
      categories: [
        cat('Q', 'Editorial', [['401', 'Editor'], ['402', 'Assistant editor'], ['403', 'Edit suite']]),
        cat('R', 'Social versions', [['421', 'Social cutdowns']]),
        cat('S', 'Audio', [['441', 'Sound design'], ['442', 'Mix'], ['443', 'Music license']]),
        cat('T', 'Finishing', [['461', 'Color grade'], ['462', 'Online and conform']]),
        cat('V', 'Misc editorial', [['481', 'Misc editorial']]),
        cat('W', 'Editorial labor and creative fees', [['501', 'Editorial creative fee']]),
        cat('X', 'VFX, design and animation', [['521', 'VFX'], ['522', 'Graphics and animation']]),
      ],
    },
  ],
  globals: [{ name: 'Prep days', value: 2 }, { name: 'Shoot days', value: 0, source: 'shoot_days' }, { name: 'Wrap days', value: 1 }],
  markups: [{ name: 'Production fee', percent: 0 }, { name: 'Insurance', percent: 0 }],
};

const blank: BudgetTemplate = {
  key: 'blank',
  name: 'Blank',
  description: 'One empty section, ready for your own categories and accounts.',
  sections: [{ name: 'Budget', categories: [] }],
  globals: [{ name: 'Shoot days', value: 0, source: 'shoot_days' }],
  markups: [],
};

export const BUDGET_TEMPLATES: BudgetTemplate[] = [feature, indie, commercial, blank];
