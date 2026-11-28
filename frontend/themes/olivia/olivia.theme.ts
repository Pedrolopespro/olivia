// The olivia theme. `astryx experimental theme editor` wrote this file once and never changes it again.
// The checked settings live in olivia.settings.json and the generated olivia.settings.ts;
// change them with `astryx experimental theme editor set olivia ...`. Add your own changes below: they win over the settings.
import {defineTheme} from '@astryxdesign/core/theme';
import {oliviaSettings} from './olivia.settings';

export const oliviaTheme = defineTheme({
  extends: oliviaSettings,
  name: 'olivia',
});
