// Public client settings (safe to publish): every table is protected by Row Level Security,
// so only signed-in, email-verified household members can read or write data.
window.APP_CONFIG = {
  NEON_AUTH_URL: 'https://ep-still-band-bjcb2t8s.neonauth.c-3.eu-west-2.aws.neon.tech/neondb/auth',
  NEON_DATA_API_URL: 'https://ep-still-band-bjcb2t8s.apirest.c-3.eu-west-2.aws.neon.tech/neondb/rest/v1',
  TEMPLATE_PATH: 'workbook.xlsx',           // stored privately as templates/workbook.xlsx
  WORKBOOK_TITLE: 'STALIN LEELA HOUSE EXPENSES',
  FILE_PREFIX: 'UK_House_Expenses',
  // Mirrors the workbook's "Total Spent" row (=SUM(...)-Savings)
  EXCLUDE_FROM_SPENT: ['Savings'],
};
