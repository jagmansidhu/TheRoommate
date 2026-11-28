package com.roomate.app.config;

import com.github.benmanes.caffeine.cache.Ticker;
import org.junit.jupiter.api.Test;
import org.springframework.cache.Cache;
import org.springframework.cache.support.SimpleCacheManager;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.*;

class CacheConfigTest {

    /** A ticker the test moves forward by hand. */
    private static final class FakeTicker implements Ticker {
        private final AtomicLong nanos = new AtomicLong();

        void advance(Duration d) {
            nanos.addAndGet(d.toNanos());
        }

        @Override
        public long read() {
            return nanos.get();
        }
    }

    private final FakeTicker ticker = new FakeTicker();

    private SimpleCacheManager manager() {
        SimpleCacheManager manager = CacheConfig.cacheManager(ticker);
        manager.initializeCaches();
        return manager;
    }

    @Test
    void registersTheCachesUsedByServices() {
        assertTrue(manager().getCacheNames()
                .containsAll(List.of("roomChores", "roomUtilities", "userChores", "userUtilities")));
    }

    @Test
    void ignoresNullValues() {
        Cache cache = manager().getCache("roomChores");
        cache.put("k", null);
        assertNull(cache.get("k"));
        assertNull(cache.putIfAbsent("k", null));
        assertNull(cache.get("k"));
        assertNull(cache.get("k", () -> null));
        assertNull(cache.get("k"));
    }

    @Test
    void storesEvictsAndClears() {
        Cache cache = manager().getCache("userUtilities");
        cache.put("a", "1");
        cache.put("b", "2");
        assertEquals("1", cache.get("a", String.class));
        assertEquals("1", cache.putIfAbsent("a", "other").get());
        assertEquals("2", cache.get("b", () -> "loaded"));
        assertEquals("loaded", cache.get("c", () -> "loaded"));

        cache.evict("a");
        assertNull(cache.get("a"));
        assertNotNull(cache.get("b"));

        cache.clear();
        assertNull(cache.get("b"));
        assertNull(cache.get("c"));
    }

    @Test
    void wrapsLoaderFailures() {
        Cache cache = manager().getCache("userChores");
        assertThrows(Cache.ValueRetrievalException.class,
                () -> cache.get("k", () -> { throw new IllegalStateException("boom"); }));
    }

    @Test
    void entriesExpireAfterTheirTtl() {
        SimpleCacheManager manager = manager();
        Cache room = manager.getCache("roomChores");
        Cache user = manager.getCache("userChores");
        room.put("k", "room");
        user.put("k", "user");

        ticker.advance(Duration.ofSeconds(59));
        assertNotNull(room.get("k"));
        assertNotNull(user.get("k"));

        ticker.advance(Duration.ofSeconds(1));
        assertNotNull(room.get("k"));
        assertNull(user.get("k"));

        ticker.advance(Duration.ofMinutes(1));
        assertNull(room.get("k"));
    }

    @Test
    void sizeNeverExceedsMaxEntries() {
        CacheConfig.NullIgnoringCaffeineCache cache =
                CacheConfig.cache("bounded", Duration.ofMinutes(1), ticker, 3);
        for (int i = 0; i < 10; i++) {
            cache.put(i, i);
        }
        cache.getNativeCache().cleanUp();
        assertTrue(cache.getNativeCache().estimatedSize() <= 3);
    }
}
