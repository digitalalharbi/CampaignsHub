<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Campaigns\Services\CoverCache;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * COVER-THUMB-001 — Owner 2026-12-01, NASEL Riwaq link «التقرير ثقيل جدًا في التحميل»: the report's content cards drew
 * cached covers of 0.6–1.5 MB at full size. A card asks for `?w=640` and gets a JPEG at that width; the original stays
 * what every other caller gets, and nothing a resize cannot do costs a card its cover.
 */
final class CoverThumbTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake(CoverCache::DISK);
    }

    private function png(int $width, int $height): string
    {
        $image = imagecreatetruecolor($width, $height);
        imagefill($image, 0, 0, (int) imagecolorallocate($image, 10, 120, 90));
        ob_start();
        imagepng($image);
        imagedestroy($image);

        return (string) ob_get_clean();
    }

    public function test_a_card_gets_a_jpeg_at_the_width_it_asked_for(): void
    {
        $original = $this->png(1080, 1920);
        Storage::disk(CoverCache::DISK)->put(CoverCache::ROOT.'/80/cover.png', $original);

        $response = $this->get('/media/covers/80/cover.png?w=640')->assertOk()->assertHeader('Content-Type', 'image/jpeg');
        $this->assertStringContainsString('max-age=604800', (string) $response->headers->get('Cache-Control'));

        $bytes = (string) file_get_contents($response->baseResponse->getFile()->getPathname());
        [$width, $height] = (array) getimagesizefromstring($bytes);
        $this->assertSame(640, $width);
        $this->assertSame(1138, $height);
        $this->assertLessThan(strlen($original), strlen($bytes));
    }

    public function test_the_original_is_unchanged_without_a_width_or_with_one_not_offered(): void
    {
        Storage::disk(CoverCache::DISK)->put(CoverCache::ROOT.'/80/cover.png', $this->png(1080, 1080));

        $this->get('/media/covers/80/cover.png')->assertOk()->assertHeader('Content-Type', 'image/png');
        $this->get('/media/covers/80/cover.png?w=999')->assertOk()->assertHeader('Content-Type', 'image/png');
    }

    public function test_a_narrow_cover_is_never_enlarged(): void
    {
        Storage::disk(CoverCache::DISK)->put(CoverCache::ROOT.'/80/small.png', $this->png(300, 200));

        $response = $this->get('/media/covers/80/small.png?w=640')->assertOk();
        [$width] = (array) getimagesize($response->baseResponse->getFile()->getPathname());
        $this->assertSame(300, $width);
    }

    public function test_a_file_that_is_not_a_picture_is_served_as_it_is_and_a_path_outside_stays_refused(): void
    {
        Storage::disk(CoverCache::DISK)->put(CoverCache::ROOT.'/ab/abc.jpg', 'JPEGBYTES');

        $this->get('/media/covers/ab/abc.jpg?w=640')->assertOk()->assertHeader('Content-Type', 'image/jpeg');
        $this->get('/media/covers/../demo/x.jpg?w=640')->assertNotFound();
        $this->get('/media/covers/ab/missing.jpg?w=640')->assertNotFound();
    }
}
