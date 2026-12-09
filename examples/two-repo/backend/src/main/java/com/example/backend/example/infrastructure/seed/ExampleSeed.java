package com.example.backend.example.infrastructure.seed;

import com.example.backend.example.ExampleEntry;
import java.util.Map;
import org.springframework.context.annotation.Profile;

/** Synthetic demo data only; kept apart from real adapters and active only without the private profile. */
@Profile("!private")
public final class ExampleSeed {
    private ExampleSeed() { }

    public static Map<String, ExampleEntry> entries() {
        return Map.of("1", new ExampleEntry("1", "First example"));
    }
}
