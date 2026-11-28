package com.roomate.app.config;

import org.junit.jupiter.api.Test;
import org.springframework.boot.env.EnvironmentPostProcessor;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.PropertySource;
import org.springframework.core.io.FileSystemResource;
import org.springframework.mock.env.MockEnvironment;

import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.util.Arrays;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;

import static org.junit.jupiter.api.Assertions.*;

class DatasourceEnvironmentValidatorTest {

    private final DatasourceEnvironmentValidator validator = new DatasourceEnvironmentValidator();

    /** An environment holding the given variables plus the real (production) application.yml, not the test one. */
    private static MockEnvironment withMainApplicationYml(Map<String, String> vars) throws IOException {
        MockEnvironment environment = new MockEnvironment();
        environment.getPropertySources().addFirst(new MapPropertySource("vars", new HashMap<>(vars)));
        for (PropertySource<?> source : new YamlPropertySourceLoader()
                .load("main application.yml", new FileSystemResource("src/main/resources/application.yml"))) {
            environment.getPropertySources().addLast(source);
        }
        return environment;
    }

    @Test
    void mainApplicationYmlStillUsesTheTemplateUrl() throws IOException {
        assertTrue(DatasourceEnvironmentValidator.usesTemplateUrl(withMainApplicationYml(Map.of())));
    }

    @Test
    void startupFailsOnAPartialSetFromAnyPropertySource() throws IOException {
        // Any property source counts, e.g. -DPOSTGRESQL_HOST=old next to Railway's PG* variables.
        MockEnvironment environment = withMainApplicationYml(Map.of("PGHOST", "new-db", "PGDATABASE", "railway",
                "PGUSER", "postgres", "PGPASSWORD", "secret"));
        environment.setProperty("POSTGRESQL_HOST", "old-db");

        IllegalStateException error = assertThrows(IllegalStateException.class,
                () -> validator.postProcessEnvironment(environment, null));
        assertTrue(error.getMessage().contains("POSTGRESQL_PASSWORD"));
    }

    @Test
    void startupFailsOnABlankValue() throws IOException {
        Map<String, String> vars = new HashMap<>(fullPostgresql());
        vars.put("POSTGRESQL_PASSWORD", "");
        MockEnvironment environment = withMainApplicationYml(vars);

        assertThrows(IllegalStateException.class, () -> validator.postProcessEnvironment(environment, null));
    }

    @Test
    void startupPassesWithACompleteSet() throws IOException {
        assertDoesNotThrow(() -> validator.postProcessEnvironment(withMainApplicationYml(fullPostgresql()), null));
    }

    @Test
    void startupSkipsValidationWhenTheUrlIsOverridden() throws IOException {
        MockEnvironment environment = withMainApplicationYml(Map.of("POSTGRESQL_HOST", "old-db"));
        environment.getPropertySources().addFirst(
                new MapPropertySource("override", Map.<String, Object>of("spring.datasource.url", "jdbc:h2:mem:testdb")));

        assertFalse(DatasourceEnvironmentValidator.usesTemplateUrl(environment));
        assertDoesNotThrow(() -> validator.postProcessEnvironment(environment, null));
    }

    @Test
    void isRegisteredAsAnEnvironmentPostProcessor() throws IOException {
        boolean registered = false;
        Enumeration<URL> factories = getClass().getClassLoader().getResources("META-INF/spring.factories");
        while (factories.hasMoreElements()) {
            Properties properties = new Properties();
            try (InputStream in = factories.nextElement().openStream()) {
                properties.load(in);
            }
            String names = properties.getProperty(EnvironmentPostProcessor.class.getName());
            if (names != null && Arrays.asList(names.trim().split("\\s*,\\s*"))
                    .contains(DatasourceEnvironmentValidator.class.getName())) {
                registered = true;
            }
        }
        assertTrue(registered);
    }

    private static List<String> problems(Map<String, String> env) {
        return DatasourceEnvironmentValidator.problems(env::get);
    }

    private static Map<String, String> fullPostgresql() {
        Map<String, String> env = new HashMap<>();
        env.put("POSTGRESQL_HOST", "db");
        env.put("POSTGRESQL_PORT", "5432");
        env.put("POSTGRESQL_DATABASE", "daroomate");
        env.put("POSTGRESQL_USERNAME", "postgres");
        env.put("POSTGRESQL_PASSWORD", "secret");
        return env;
    }

    @Test
    void acceptsACompletePostgresqlSetEvenWithStrayPgVariables() {
        Map<String, String> env = fullPostgresql();
        env.put("PGPASSWORD", "from-a-psql-shell");
        assertTrue(problems(env).isEmpty());
    }

    @Test
    void acceptsPgVariablesAlone() {
        assertTrue(problems(Map.of("PGHOST", "postgres.railway.internal", "PGDATABASE", "railway",
                "PGUSER", "postgres", "PGPASSWORD", "secret")).isEmpty());
    }

    @Test
    void acceptsNothingSetSoPlaceholderErrorsNameTheVariable() {
        assertTrue(problems(Map.of()).isEmpty());
    }

    @Test
    void rejectsALeftoverPostgresqlVariableNextToPgVariables() {
        List<String> problems = problems(Map.of("POSTGRESQL_HOST", "old-db", "PGHOST", "new-db",
                "PGDATABASE", "railway", "PGUSER", "postgres", "PGPASSWORD", "secret"));
        assertEquals(1, problems.size());
        assertTrue(problems.get(0).contains("POSTGRESQL_PASSWORD"));
        assertFalse(problems.get(0).contains("POSTGRESQL_HOST,"));
    }

    @Test
    void rejectsBlankValues() {
        Map<String, String> env = fullPostgresql();
        env.put("POSTGRESQL_PASSWORD", "");
        assertEquals(List.of("POSTGRESQL_PASSWORD is set but empty"), problems(env));

        assertEquals(List.of("PGHOST is set but empty"), problems(Map.of("PGHOST", " ", "PGPASSWORD", "secret")));
    }
}
