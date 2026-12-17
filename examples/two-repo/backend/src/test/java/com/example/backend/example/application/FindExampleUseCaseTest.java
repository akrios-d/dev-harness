package com.example.backend.example.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.example.backend.example.ExampleEntry;
import com.example.backend.example.application.port.IExampleRepository;
import java.util.Optional;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

class FindExampleUseCaseTest {
    private final IExampleRepository repository = mock(IExampleRepository.class);
    private final FindExampleUseCase useCase = new FindExampleUseCase(repository);

    @Test
    @Tag("example/read-an-example/existing-id")
    void returnsEntryFromThePort() {
        var entry = new ExampleEntry("1", "First example");
        when(repository.find("1")).thenReturn(Optional.of(entry));
        assertThat(useCase.find("1")).contains(entry);
    }

    @Test
    @Tag("example/read-an-example/unknown-id")
    void returnsEmptyWhenThePortHasNoEntry() {
        when(repository.find("missing")).thenReturn(Optional.empty());
        assertThat(useCase.find("missing")).isEmpty();
        verify(repository).find("missing");
    }
}
