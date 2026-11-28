package com.roomate.app.config;

import org.junit.jupiter.api.Test;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class DatasourceEnvironmentValidatorTest {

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
