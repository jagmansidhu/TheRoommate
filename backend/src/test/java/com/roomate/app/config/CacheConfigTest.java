package com.roomate.app.config;

import org.junit.jupiter.api.Test;
import org.springframework.cache.Cache;
import org.springframework.cache.support.SimpleCacheManager;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;

import static org.junit.jupiter.api.Assertions.*;

class CacheConfigTest {

    /** A clock the test moves forward by hand. */
    private static final class MutableClock extends Clock {
        private Instant now = Instant.parse("2026-01-01T00:00:00Z");

        void advance(Duration d) {
            now = now.plus(d);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    private final MutableClock clock = new MutableClock();

    private SimpleCacheManager manager() {
        SimpleCacheManager manager = CacheConfig.cacheManager(clock);
        manager.initializeCaches();
        return manager;
    }

    @Test
    void registersTheCachesUsedByServices() {
        assertTrue(manager().getCacheNames()
                .containsAll(java.util.List.of("roomChores", "roomUtilities", "userChores", "userUtilities")));
    }

    @Test
    void ignoresNullValues() {
        Cache cache = manager().getCache("roomChores");
        cache.put("k", null);
        assertNull(cache.get("k"));
        assertNull(cache.putIfAbsent("k", null));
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

        clock.advance(Duration.ofSeconds(59));
        assertNotNull(room.get("k"));
        assertNotNull(user.get("k"));

        clock.advance(Duration.ofSeconds(1));
        assertNotNull(room.get("k"));
        assertNull(user.get("k"));

        clock.advance(Duration.ofMinutes(1));
        assertNull(room.get("k"));
    }

    @Test
    void sizeNeverExceedsMaxEntries() {
        CacheConfig.ExpiringInMemoryCache cache =
                new CacheConfig.ExpiringInMemoryCache("bounded", Duration.ofMinutes(1), clock, 3);
        for (int i = 0; i < 10; i++) {
            clock.advance(Duration.ofMillis(1));
            cache.put(i, i);
        }
        assertEquals(3, cache.size());
        assertNotNull(cache.get(9));
        assertNull(cache.get(0));
    }
}
