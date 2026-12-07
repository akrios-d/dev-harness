package com.example.backend.example.application;

import com.example.backend.example.ExampleEntry;
import com.example.backend.example.IExamples;
import com.example.backend.example.application.port.IExampleRepository;
import java.util.Optional;

public class FindExampleUseCase implements IExamples {
    private final IExampleRepository repository;

    public FindExampleUseCase(IExampleRepository repository) {
        this.repository = repository;
    }

    @Override
    public Optional<ExampleEntry> find(String id) {
        return repository.find(id);
    }
}
