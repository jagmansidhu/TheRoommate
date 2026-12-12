package com.roomate.app.service.implementation;

import com.roomate.app.exceptions.UserApiError;
import com.roomate.app.repository.budget.BudgetEntryRepository;
import com.roomate.app.repository.budget.ReceiptStorageRepository;
import com.roomate.app.repository.budget.UserBudgetRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.test.web.client.ResponseCreator;
import org.springframework.web.client.RestTemplate;

import java.io.IOException;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.anything;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

/** Upload failures must not hand the internal webhook URL or upstream error text to the client. */
class BudgetServiceUploadTest {

    private static final String WEBHOOK = "http://n8n.railway.internal:5678/webhook/secret-webhook-id";

    private BudgetServiceImpl service;
    private MockRestServiceServer n8n;

    @BeforeEach
    void setUp() {
        service = new BudgetServiceImpl(
                mock(BudgetEntryRepository.class), mock(UserBudgetRepository.class), mock(ReceiptStorageRepository.class));
        ReflectionTestUtils.setField(service, "n8nWebhookUrl", WEBHOOK);
        n8n = MockRestServiceServer.bindTo((RestTemplate) ReflectionTestUtils.getField(service, "restTemplate")).build();
    }

    private void assertSanitizedFailure(ResponseCreator response) {
        n8n.expect(anything()).andRespond(response);
        MockMultipartFile file = new MockMultipartFile("files[]", "r.png", "image/png", new byte[]{1, 2, 3});

        UserApiError error = assertThrows(UserApiError.class,
                () -> service.uploadReceipts("user@example.com", List.of(file)));

        assertEquals(BudgetServiceImpl.UPLOAD_FAILED, error.getMessage());
        assertFalse(error.getMessage().contains("n8n"));
        assertFalse(error.getMessage().contains("secret"));
        n8n.verify();
    }

    @Test
    void upstreamServerErrorIsSanitized() {
        assertSanitizedFailure(withServerError().body("stack trace from " + WEBHOOK));
    }

    @Test
    void nonSuccessStatusIsSanitized() {
        assertSanitizedFailure(withStatus(HttpStatus.FOUND));
    }

    @Test
    void connectionFailureIsSanitized() {
        assertSanitizedFailure(withException(new IOException("Connection refused: " + WEBHOOK)));
    }
}
