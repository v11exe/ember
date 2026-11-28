// Executes the actual persisted native colour-field algorithm without a browser.
#include "ember_page_tint_math.h"

using namespace ember;

int main() {
  if (PageTintFromColor(255, 255, 255, 255) != PageTintPixel()) return 1;
  if (PageTintFromColor(0, 0, 0, 255) != PageTintPixel()) return 2;
  if (PageTintFromColor(0, 0, 255, 0) != PageTintPixel()) return 3;
  auto blue = PageTintFromColor(0, 0, 255, 255);
  if (blue.b <= blue.r || blue.a >= 168) return 4;
  for (int r = 0; r <= 255; r += 15) {
    for (int g = 0; g <= 255; g += 15) {
      for (int b = 0; b <= 255; b += 15) {
        auto pixel = PageTintFromColor(r, g, b, 255);
        if (pixel.a < 158 || pixel.a > 168 || pixel.r < 0 || pixel.g < 0 ||
            pixel.b < 0 || pixel.r > 96 || pixel.g > 96 || pixel.b > 96) return 5;
        int luminance = (54 * pixel.r + 183 * pixel.g + 19 * pixel.b) / 256;
        if ((luminance * pixel.a + 255 * (255 - pixel.a)) / 255 > 107) return 6;
      }
    }
  }
  PageTintPixel field[kPageTintGrid * kPageTintGrid];
  for (int y = 17; y < 31; ++y)
    for (int x = 0; x < 13; ++x)
      field[y * kPageTintGrid + x] = blue;
  BlurPageTint(field);
  auto near = field[24 * kPageTintGrid + 1];
  auto far = field[24 * kPageTintGrid + 47];
  if (near.b <= near.r || far != PageTintPixel()) return 7;
  if (BlendPageTint(near, far, 0) != near ||
      BlendPageTint(near, far, 255) != far) return 8;
  return 0;
}
