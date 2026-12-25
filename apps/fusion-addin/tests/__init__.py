"""Tests of the Fusion add-in with a stand-in for Fusion. They run with `npm run test:node` (scripts/roadmap/fusion-addin.test.mjs)
or with: python3 -B -m unittest discover -s apps/fusion-addin/tests -t apps/fusion-addin"""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
for folder in (os.path.join(HERE, 'stub'), os.path.dirname(HERE)):
    if folder not in sys.path:
        sys.path.insert(0, folder)
