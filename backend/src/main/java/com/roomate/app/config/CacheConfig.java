package com.roomate.app.config;

import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.cache.support.SimpleCacheManager;
import org.springframework.cache.support.SimpleValueWrapper;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.lang.Nullable;

import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ConcurrentHashMap;

/**
 * In-process caching for chores and utilities.
 *
 * Each backend instance keeps its own bounded cache, so entries live only for a short TTL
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
        return cacheManager(Clock.systemUTC());
    }

    static SimpleCacheManager cacheManager(Clock clock) {
        SimpleCacheManager manager = new SimpleCacheManager();
        manager.setCaches(List.of(
                new ExpiringInMemoryCache("roomChores", ROOM_TTL, clock, MAX_ENTRIES_PER_CACHE),
                new ExpiringInMemoryCache("roomUtilities", ROOM_TTL, clock, MAX_ENTRIES_PER_CACHE),
                new ExpiringInMemoryCache("userChores", USER_TTL, clock, MAX_ENTRIES_PER_CACHE),
                new ExpiringInMemoryCache("userUtilities", USER_TTL, clock, MAX_ENTRIES_PER_CACHE)));
        return manager;
    }

    /** A cache whose entries expire after a fixed TTL and whose size never exceeds maxEntries. Null values are not stored. */
    static final class ExpiringInMemoryCache implements Cache {

        private record Entry(Object value, long expiresAtMillis) {
        }

        private final String name;
        private final long ttlMillis;
        private final Clock clock;
        private final int maxEntries;
        private final ConcurrentHashMap<Object, Entry> store = new ConcurrentHashMap<>();

        ExpiringInMemoryCache(String name, Duration ttl, Clock clock, int maxEntries) {
            this.name = name;
            this.ttlMillis = ttl.toMillis();
            this.clock = clock;
            this.maxEntries = maxEntries;
        }

        @Override
        public String getName() {
            return name;
        }

        @Override
        public Object getNativeCache() {
            return store;
        }

        int size() {
            return store.size();
        }

        @Override
        @Nullable
        public ValueWrapper get(Object key) {
            Object value = lookup(key);
            return value == null ? null : new SimpleValueWrapper(value);
        }

        @Override
        @Nullable
        @SuppressWarnings("unchecked")
        public <T> T get(Object key, @Nullable Class<T> type) {
            Object value = lookup(key);
            if (value != null && type != null && !type.isInstance(value)) {
                throw new IllegalStateException(
                        "Cached value is not of required type [" + type.getName() + "]: " + value);
            }
            return (T) value;
        }

        @Override
        @Nullable
        @SuppressWarnings("unchecked")
        public <T> T get(Object key, Callable<T> valueLoader) {
            Object cached = lookup(key);
            if (cached != null) {
                return (T) cached;
            }
            T loaded;
            try {
                loaded = valueLoader.call();
            } catch (Exception e) {
                throw new ValueRetrievalException(key, valueLoader, e);
            }
            put(key, loaded);
            return loaded;
        }

        @Override
        public void put(Object key, @Nullable Object value) {
            if (value == null) {
                store.remove(key);
                return;
            }
            makeRoomFor(key);
            store.put(key, new Entry(value, clock.millis() + ttlMillis));
        }

        @Override
        @Nullable
        public ValueWrapper putIfAbsent(Object key, @Nullable Object value) {
            if (value == null) {
                return get(key);
            }
            makeRoomFor(key);
            Entry fresh = new Entry(value, clock.millis() + ttlMillis);
            Entry current = store.compute(key, (k, cur) -> cur == null || isExpired(cur) ? fresh : cur);
            return current == fresh ? null : new SimpleValueWrapper(current.value());
        }

        @Override
        public void evict(Object key) {
            store.remove(key);
        }

        @Override
        public void clear() {
            store.clear();
        }

        @Nullable
        private Object lookup(Object key) {
            Entry entry = store.get(key);
            if (entry == null) {
                return null;
            }
            if (isExpired(entry)) {
                store.remove(key, entry);
                return null;
            }
            return entry.value();
        }

        private boolean isExpired(Entry entry) {
            return clock.millis() >= entry.expiresAtMillis();
        }

        /** Keeps the cache under maxEntries: drop expired entries first, then the ones closest to expiry. */
        private void makeRoomFor(Object key) {
            if (store.containsKey(key) || store.size() < maxEntries) {
                return;
            }
            long now = clock.millis();
            store.entrySet().removeIf(e -> now >= e.getValue().expiresAtMillis());
            while (store.size() >= maxEntries) {
                Object oldest = null;
                long oldestExpiry = Long.MAX_VALUE;
                for (Map.Entry<Object, Entry> e : store.entrySet()) {
                    if (e.getValue().expiresAtMillis() < oldestExpiry) {
                        oldestExpiry = e.getValue().expiresAtMillis();
                        oldest = e.getKey();
                    }
                }
                if (oldest == null) {
                    return;
                }
                store.remove(oldest);
            }
        }
    }
}
