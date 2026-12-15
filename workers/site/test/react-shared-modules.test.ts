// Modules shared by the Worker and React must not import middleware/i18n.ts: it imports all 14 locale files
// statically, and a React page that uses such a module would download every language (SEO audit Phase 5: the
// article page chunk did, through middleware/articleExtras.ts). They take a translator from the caller instead.
import { describe, expect, it } from 'vitest';
import articleExtras from '../../../middleware/articleExtras.ts?raw';
import blogTopicSeo from '../../../middleware/labels/blogTopicSeo.ts?raw';
import images from '../../../middleware/images.ts?raw';
import servicePhotos from '../../../middleware/servicePhotos.ts?raw';
import blogLabels from '../../../middleware/labels/blogLabels.ts?raw';

describe('modules React imports', () => {
  it('do not import the Worker i18n (every locale file)', () => {
    for (const [name, src] of Object.entries({ articleExtras, blogTopicSeo, images, servicePhotos, blogLabels })) {
      expect(src, name).not.toMatch(/from ['"](\.\.?\/)+i18n['"]/);
    }
  });
});
