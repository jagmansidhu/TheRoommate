package com.roomate.app.config;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.env.EnvironmentPostProcessor;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.PropertySource;

import java.util.ArrayList;
import java.util.List;

/**
 * Fails startup when the database variables are half-set.
 *
 * application.yml resolves each part of the JDBC URL as POSTGRESQL_X, falling back to Railway's PGX. A leftover
 * POSTGRESQL_HOST next to the new PG* variables would silently pair the old host with the new password, and a blank
 * POSTGRESQL_PASSWORD would count as set. So if any POSTGRESQL_* variable exists, all five must be present and
 * non-blank; with none of them, the PG* variables are used and every one that is present must be non-blank.
 * Names are looked up through the Environment, so OS variables, -D system properties, SPRING_APPLICATION_JSON and
 * command-line args are all checked, matching how the application.yml placeholders resolve.
 * Only runs when spring.datasource.url is the application.yml template (tests and explicit URLs are left alone);
 * DatasourceEnvironmentValidatorTest loads the real application.yml to keep TEMPLATE_MARKER in step with it.
 */
public class DatasourceEnvironmentValidator implements EnvironmentPostProcessor {

    static final List<String> POSTGRESQL_VARS = List.of(
            "POSTGRESQL_HOST", "POSTGRESQL_PORT", "POSTGRESQL_DATABASE", "POSTGRESQL_USERNAME", "POSTGRESQL_PASSWORD");
    static final List<String> PG_VARS = List.of("PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD");
    /** Present in application.yml's raw spring.datasource.url template. */
    static final String TEMPLATE_MARKER = "${POSTGRESQL_HOST";

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment environment, SpringApplication application) {
        if (!usesTemplateUrl(environment)) {
            return;
        }
        List<String> problems = problems(environment::getProperty);
        if (!problems.isEmpty()) {
            throw new IllegalStateException("Invalid database environment: " + String.join("; ", problems));
        }
    }

    interface Lookup {
        String get(String name);
    }

    static List<String> problems(Lookup env) {
        List<String> problems = new ArrayList<>();
        boolean anyPostgresql = POSTGRESQL_VARS.stream().anyMatch(name -> env.get(name) != null);
        if (anyPostgresql) {
            List<String> missing = new ArrayList<>();
            List<String> blank = new ArrayList<>();
            for (String name : POSTGRESQL_VARS) {
                String value = env.get(name);
                if (value == null) {
                    missing.add(name);
                } else if (value.isBlank()) {
                    blank.add(name);
                }
            }
            if (!missing.isEmpty()) {
                problems.add("POSTGRESQL_* is partly set, missing " + String.join(", ", missing)
                        + ". Set all five POSTGRESQL_* variables, or remove them all to use Railway's PG* variables");
            }
            if (!blank.isEmpty()) {
                problems.add(String.join(", ", blank) + " is set but empty");
            }
            return problems;
        }
        List<String> blank = new ArrayList<>();
        for (String name : PG_VARS) {
            String value = env.get(name);
            if (value != null && value.isBlank()) {
                blank.add(name);
            }
        }
        if (!blank.isEmpty()) {
            problems.add(String.join(", ", blank) + " is set but empty");
        }
        return problems;
    }

    static boolean usesTemplateUrl(ConfigurableEnvironment environment) {
        for (PropertySource<?> source : environment.getPropertySources()) {
            Object raw = source.getProperty("spring.datasource.url");
            if (raw != null) {
                return raw.toString().contains(TEMPLATE_MARKER);
            }
        }
        return false;
    }
}
