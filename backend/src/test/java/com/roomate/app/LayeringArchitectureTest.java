package com.roomate.app;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Enforces controller -> service -> repository -> entities, plus the dto and config limits in RULES.
 * harness.json repeats these boundaries for the diff check; scripts/harness-check.test.mjs fails if they differ.
 */
class LayeringArchitectureTest {

    private static final Path APP_ROOT = Paths.get("src/main/java/com/roomate/app");
    private static final String BASE = "com.roomate.app.";
    private static final Pattern COMMENT_LINE = Pattern.compile("^\\s*(?:/?\\*|//)");
    /** Any full app class name, so inline names count as well as imports. */
    private static final Pattern REFERENCE = Pattern.compile("\\b(com\\.roomate\\.app\\.[\\w.*]+)");

    private record Rule(String layer, String forbidden) {
    }

    private static final List<Rule> RULES = List.of(
            new Rule("entities", "controller"),
            new Rule("entities", "service"),
            new Rule("entities", "repository"),
            new Rule("entities", "dto"),
            new Rule("entities", "config"),
            new Rule("repository", "controller"),
            new Rule("repository", "service"),
            new Rule("dto", "controller"),
            new Rule("dto", "service"),
            new Rule("dto", "repository"),
            new Rule("service", "controller"),
            new Rule("controller", "repository"),
            new Rule("controller", "service.implementation"));

    /** Imports that predate this test. Do not add new ones. */
    private static final Set<String> KNOWN_VIOLATIONS = Set.of(
            "controller/AuthController.java -> com.roomate.app.repository.UserRepository",
            "controller/UserController.java -> com.roomate.app.service.implementation.UserServiceImplementation");

    static List<String> violations(String relPath, String source) {
        int slash = relPath.indexOf('/');
        if (slash < 0) {
            return List.of();
        }
        String layer = relPath.substring(0, slash);
        List<String> found = new ArrayList<>();
        for (String line : source.lines().toList()) {
            if (COMMENT_LINE.matcher(line).find()) {
                continue;
            }
            Matcher m = REFERENCE.matcher(line);
            while (m.find()) {
                String imported = m.group(1);
                for (Rule rule : RULES) {
                    String forbidden = BASE + rule.forbidden() + ".";
                    if (rule.layer().equals(layer) && imported.startsWith(forbidden)) {
                        found.add(relPath + " -> " + imported);
                        break;
                    }
                }
            }
        }
        return found;
    }

    private static List<String> scanMainSources() throws IOException {
        List<String> all = new ArrayList<>();
        try (Stream<Path> files = Files.walk(APP_ROOT)) {
            for (Path file : files.filter(p -> p.toString().endsWith(".java")).sorted().toList()) {
                String rel = APP_ROOT.relativize(file).toString().replace('\\', '/');
                all.addAll(violations(rel, Files.readString(file, StandardCharsets.UTF_8)));
            }
        }
        return all;
    }

    @Test
    void mainSourcesRespectLayering() throws IOException {
        assertTrue(Files.isDirectory(APP_ROOT), "run from the backend module: " + APP_ROOT.toAbsolutePath());
        List<String> fresh = scanMainSources().stream()
                .filter(v -> !KNOWN_VIOLATIONS.contains(v))
                .collect(Collectors.toList());
        assertEquals(List.of(), fresh,
                "Layering is controller -> service -> repository -> entities. Move the logic into the right layer.");
    }

    @Test
    void knownViolationsAreStillPresent() throws IOException {
        List<String> all = scanMainSources();
        for (String known : KNOWN_VIOLATIONS) {
            assertTrue(all.contains(known), "Fixed, so remove it from KNOWN_VIOLATIONS: " + known);
        }
    }

    @Test
    void flagsImportsThatCrossLayers() {
        assertEquals(1, violations("service/implementation/FooServiceImpl.java",
                "import com.roomate.app.controller.RoomController;").size());
        assertEquals(1, violations("entities/FooEntity.java",
                "import com.roomate.app.dto.RoomDto;").size());
        assertEquals(1, violations("repository/FooRepository.java",
                "import static com.roomate.app.service.RoomService.LIMIT;").size());
        assertEquals(1, violations("controller/FooController.java",
                "import com.roomate.app.repository.*;").size());
        assertEquals(1, violations("controller/FooController.java",
                "import com.roomate.app.service.implementation.RoomServiceImplt;").size());
        assertEquals(1, violations("controller/FooController.java",
                "    private com.roomate.app.repository.RoomRepository rooms;").size());
        assertEquals(List.of("controller/FooController.java -> com.roomate.app.service.implementation.RoomServiceImplt"),
                violations("controller/FooController.java", "private final com.roomate.app.service.RoomService svc"
                        + " = new com.roomate.app.service.implementation.RoomServiceImplt();"));
    }

    @Test
    void allowsImportsThatFollowLayers() {
        String controller = String.join("\n",
                "import com.roomate.app.service.RoomService;",
                "import com.roomate.app.dto.RoomDto;",
                "import com.roomate.app.exceptions.UserApiError;");
        assertEquals(List.of(), violations("controller/FooController.java", controller));
        assertEquals(List.of(), violations("service/implementation/FooServiceImpl.java",
                "import com.roomate.app.repository.RoomRepository;"));
        assertEquals(List.of(), violations("StartOneApplication.java",
                "import com.roomate.app.controller.RoomController;"));
    }
}
