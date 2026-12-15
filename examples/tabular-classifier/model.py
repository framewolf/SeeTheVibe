"""A small multi-layer perceptron for fixed-length feature vectors."""
import torch.nn as nn


class MLP(nn.Module):
    def __init__(self, in_features: int, hidden_dim: int = 64, num_classes: int = 3,
                 dropout: float = 0.0):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(in_features, hidden_dim),
            nn.ReLU(),
            nn.Dropout(dropout),
            nn.Linear(hidden_dim, hidden_dim),
            nn.ReLU(),
            nn.Dropout(dropout),
            nn.Linear(hidden_dim, num_classes),
        )

    def forward(self, x):
        return self.net(x)
