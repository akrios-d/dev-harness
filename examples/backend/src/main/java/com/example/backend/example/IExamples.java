package com.example.backend.example;

import java.util.Optional;

public interface IExamples {
    Optional<ExampleEntry> find(String id);
}
