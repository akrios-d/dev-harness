package com.example.backend.example;

/**
 * Domain model, independent of the generated HTTP DTOs. It is public because the {@code web}
 * sub-package needs it; other modules may use it too because it sits at the module root.
 */
public record ExampleEntry(String id, String name) {}
