package com.roomate.app.config;

import com.github.benmanes.caffeine.cache.Caffeine;
import com.github.benmanes.caffeine.cache.Ticker;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.cache.caffeine.CaffeineCache;
import org.springframework.cache.support.SimpleCacheManager;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.lang.Nullable;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.Callable;

/**
 * In-process caching for chores and utilities.
 *
 * Each backend instance keeps its own bounded Caffeine caches, so entries live only for a short TTL
 * and @CacheEvict calls clear them on writes.
 */
@Configuration
@EnableCaching
public class CacheConfig {

    static final int MAX_ENTRIES_PER_CACHE = 1_000;
    static final Duration ROOM_TTL = Duration.ofMinutes(2);
    static final Duration USER_TTL = Duration.ofMinutes(1);

    @Bean
    public CacheManager cacheManager() {
        return cacheManager(Ticker.systemTicker());
    }

    static SimpleCacheManager cacheManager(Ticker ticker) {
        SimpleCacheManager manager = new SimpleCacheManager();
        manager.setCaches(List.of(
                cache("roomChores", ROOM_TTL, ticker, MAX_ENTRIES_PER_CACHE),
                cache("roomUtilities", ROOM_TTL, ticker, MAX_ENTRIES_PER_CACHE),
                cache("userChores", USER_TTL, ticker, MAX_ENTRIES_PER_CACHE),
                cache("userUtilities", USER_TTL, ticker, MAX_ENTRIES_PER_CACHE)));
        return manager;
    }

    static NullIgnoringCaffeineCache cache(String name, Duration ttl, Ticker ticker, int maxEntries) {
        return new NullIgnoringCaffeineCache(name, Caffeine.newBuilder()
                .maximumSize(maxEntries)
                .expireAfterWrite(ttl)
                .ticker(ticker)
                .build());
    }

    /** Null values are never stored, matching the old Redis cache's disableCachingNullValues(). */
    static final class NullIgnoringCaffeineCache extends CaffeineCache {

        NullIgnoringCaffeineCache(String name, com.github.benmanes.caffeine.cache.Cache<Object, Object> cache) {
            super(name, cache, false);
        }

        @Override
        public void put(Object key, @Nullable Object value) {
            if (value == null) {
                evict(key);
                return;
            }
            super.put(key, value);
        }

        @Override
        @Nullable
        public ValueWrapper putIfAbsent(Object key, @Nullable Object value) {
            if (value == null) {
                return get(key);
            }
            return super.putIfAbsent(key, value);
        }

        /** A null from the loader is returned as-is and not cached (Caffeine stores nothing for a null mapping). */
        @Override
        @Nullable
        @SuppressWarnings("unchecked")
        public <T> T get(Object key, Callable<T> valueLoader) {
            return (T) getNativeCache().get(key, k -> {
                try {
                    return valueLoader.call();
                } catch (Exception e) {
                    throw new ValueRetrievalException(key, valueLoader, e);
                }
            });
        }
    }
}
