package com.example.backend.example.application.port;

import com.example.backend.example.ExampleEntry;
import java.util.Optional;

public interface IExampleRepository {
    Optional<ExampleEntry> find(String id);
}
